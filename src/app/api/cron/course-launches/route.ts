import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db/connect';
import { Course } from '@/lib/db/models/courses';
import { CourseWaitlist } from '@/lib/db/models/growth';
import { sendEmail } from '@/lib/email/service';
import { getAppUrl } from '@/lib/config';
import { createEncryptedDatabaseBackup } from '@/lib/backup/service';

export const runtime = 'nodejs';
export const maxDuration = 60;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = request.headers.get('authorization') || '';
  if (!secret || secret.length < 32) return false;
  const expectedBytes = Buffer.from('Bearer ' + secret);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  try {
    await connectDB();
    const now = new Date();
    let backup: Awaited<ReturnType<typeof createEncryptedDatabaseBackup>> | null = null;
    let backupFailed = false;
    try {
      backup = await createEncryptedDatabaseBackup();
    } catch (error) {
      backupFailed = true;
      console.error('Daily encrypted backup failed.', error instanceof Error ? error.name : 'UnknownError');
    }

    const due = await Course.find({
      published: true,
      enrollmentOpen: false,
      launchAt: { $lte: now, $ne: null },
    }).select('_id title slug').lean();

    let opened = 0;
    for (const course of due) {
      const result = await Course.updateOne(
        { _id: course._id, published: true, enrollmentOpen: false, launchAt: { $lte: now } },
        { $set: { enrollmentOpen: true } },
      );
      if (result.modifiedCount) opened++;
    }

    // Notify waitlist members in bounded batches. A failed delivery is not marked
    // as sent, so a later cron invocation can safely retry it.
    const launched = await Course.find({
      published: true,
      enrollmentOpen: true,
      launchAt: { $lte: now, $ne: null },
    }).select('_id title slug').lean();

    let sent = 0;
    let failed = 0;
    for (const course of launched) {
      const pending = await CourseWaitlist.find({
        courseId: course._id,
        notifiedAt: { $exists: false },
      }).sort({ createdAt: 1 }).limit(250).lean();

      for (const member of pending) {
        try {
          const link = getAppUrl() + '/course/' + course.slug;
          const arabic = member.language === 'ar';
          await sendEmail({
            to: member.email,
            kind: 'waitlist-launch',
            subject: arabic ? 'أكاديمية آيات: التسجيل أصبح متاحاً' : 'Ayat Academy: enrollment is now open',
            text: arabic
              ? 'مرحباً،\n\nأصبح التسجيل متاحاً الآن في دورة ' + course.title + '.\n\nيمكنك الاطلاع على تفاصيل الدورة والتسجيل هنا: ' + link + '\n\nهذه رسالة مرتبطة بطلبك للانضمام إلى قائمة الانتظار.'
              : 'Hello,\n\nEnrollment is now open for ' + course.title + '.\n\nView the course and enroll here: ' + link + '\n\nYou are receiving this transactional update because you joined this course waitlist.',
          });
          await CourseWaitlist.updateOne(
            { _id: member._id, notifiedAt: { $exists: false } },
            { $set: { notifiedAt: now } },
          );
          sent++;
        } catch {
          failed++;
          console.error('Waitlist launch email could not be delivered.');
        }
      }
    }

    return NextResponse.json({ ok: true, opened, sent, failed, backup: backup ? { pathname: backup.pathname, sizeBytes: backup.sizeBytes, collectionCount: backup.collectionCount, documentCount: backup.documentCount, pruned: backup.pruned } : null, backupFailed, checkedAt: now.toISOString() }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Course launch cron failed.', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'Course launch processing failed.' }, { status: 503 });
  }
}
