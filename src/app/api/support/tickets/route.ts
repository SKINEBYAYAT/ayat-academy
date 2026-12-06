import {NextResponse} from 'next/server';
import {z} from 'zod';
import {requireUser} from '@/lib/auth/session';
import {SupportTicket} from '@/lib/db/models/support';
import {errorResponse,readJson,sameOrigin} from '@/lib/http';
import {rateLimit} from '@/lib/auth/rate-limit';
import {sendEmail} from '@/lib/email/service';

const schema=z.object({
  category:z.enum(['device','payment','certificate_name','account','suspension_appeal','technical','other']),
  subject:z.string().trim().min(3).max(180),
  message:z.string().trim().min(10).max(8000),
});

export async function GET(){
  try{
    const user=await requireUser();
    const tickets=await SupportTicket.find({userId:user._id}).select('category subject message status priority createdAt updatedAt resolvedAt').sort({createdAt:-1}).limit(100).lean();
    return NextResponse.json({tickets},{headers:{'Cache-Control':'no-store'}});
  }catch(e){return errorResponse(e);}
}

export async function POST(request:Request){
  try{
    sameOrigin(request);
    const user=await requireUser();
    await rateLimit('support:'+user._id,10);
    const input=schema.parse(await readJson(request));
    const urgent=['payment','account','suspension_appeal'].includes(input.category);
    const ticket=await SupportTicket.create({...input,userId:user._id,priority:urgent?'urgent':'normal'});

    const supportInbox=process.env.SUPPORT_EMAIL_TO?.trim();
    if(supportInbox){
      try{
        const studentEmail=typeof user.email==='string' ? user.email : undefined;
        await sendEmail({
          to:supportInbox,
          subject:`[Ayat Academy support] ${input.subject}`,
          text:[
            'A new support request was submitted.',
            '',
            `Ticket ID: ${String(ticket._id)}`,
            `Student account: ${String(user._id)}`,
            `Student email: ${studentEmail || 'Not available'}`,
            `Category: ${input.category}`,
            `Priority: ${urgent?'Urgent':'Normal'}`,
            '',
            'Message:',
            input.message,
          ].join('\n'),
          kind:'support',
          replyTo:studentEmail,
        });
      }catch(emailError){
        console.error('Support notification email failed:', emailError);
      }
    }else{
      console.error('Support notification email skipped: SUPPORT_EMAIL_TO is not configured.');
    }

    return NextResponse.json({ticket},{status:201});
  }catch(e){return errorResponse(e);}
}
