export type ReadinessItem = {
  key: string;
  label: string;
  ready: boolean;
  detail: string;
};

type EnvLike = Record<string, string | undefined>;

export function launchReadiness(env: EnvLike): ReadinessItem[] {
  let appUrlReady = false;
  try {
    const url = new URL(env.APP_URL || '');
    appUrlReady = url.protocol === 'https:';
  } catch {}

  const smtpPort = Number(env.SMTP_PORT || 587);
  const smtpReady = env.EMAIL_PROVIDER === 'smtp'
    && Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD && env.EMAIL_FROM)
    && Number.isInteger(smtpPort)
    && smtpPort > 0
    && smtpPort <= 65535;

  return [
    {
      key: 'app-url',
      label: 'Production application URL',
      ready: appUrlReady,
      detail: appUrlReady ? 'APP_URL uses HTTPS.' : 'Set APP_URL to the final HTTPS production URL.',
    },
    {
      key: 'database',
      label: 'MongoDB',
      ready: Boolean(env.MONGODB_URI),
      detail: env.MONGODB_URI ? 'Database connection string is configured.' : 'MONGODB_URI is missing.',
    },
    {
      key: 'auth',
      label: 'Authentication secret',
      ready: Boolean(env.AUTH_SECRET && env.AUTH_SECRET.length >= 32),
      detail: env.AUTH_SECRET && env.AUTH_SECRET.length >= 32 ? 'AUTH_SECRET is configured.' : 'Use an AUTH_SECRET of at least 32 characters.',
    },
    {
      key: 'email',
      label: 'Transactional email',
      ready: smtpReady,
      detail: smtpReady ? 'SMTP email is configured.' : 'Complete SMTP_HOST, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM, and EMAIL_PROVIDER=smtp.',
    },
    {
      key: 'media',
      label: 'Production media storage',
      ready: Boolean(env.MEDIA_PROVIDER && env.MEDIA_PROVIDER !== 'local-dev'),
      detail: env.MEDIA_PROVIDER && env.MEDIA_PROVIDER !== 'local-dev'
        ? 'A production media provider is configured.'
        : 'MEDIA_PROVIDER is still local-dev or unset. Production uploads need durable cloud storage.',
    },
    {
      key: 'backup',
      label: 'Encrypted off-site database backup',
      ready: Boolean(env.BACKUP_ENCRYPTION_KEY && /^[a-f\d]{64}$/i.test(env.BACKUP_ENCRYPTION_KEY) && env.BLOB_READ_WRITE_TOKEN && env.BACKUP_MONGODB_URI),
      detail: env.BACKUP_ENCRYPTION_KEY && /^[a-f\d]{64}$/i.test(env.BACKUP_ENCRYPTION_KEY) && env.BLOB_READ_WRITE_TOKEN && env.BACKUP_MONGODB_URI ? 'Daily AES-256-GCM backups use dedicated read-only database credentials and Blob storage.' : 'Set a 32-byte hex BACKUP_ENCRYPTION_KEY, BACKUP_MONGODB_URI with read-only access, and Vercel Blob storage.',
    },
    {
      key: 'cron',
      label: 'Scheduled course launches',
      ready: Boolean(env.CRON_SECRET && env.CRON_SECRET.length >= 32),
      detail: env.CRON_SECRET && env.CRON_SECRET.length >= 32 ? 'The scheduled launch endpoint has an authentication secret.' : 'Set CRON_SECRET to a random secret of at least 32 characters. Hobby deployments process scheduled launches once daily at 00:00 UTC.',
    },
    {
      key: 'payments',
      label: 'Live payment provider',
      ready: false,
      detail: 'Payment setup and a real end-to-end transaction test must be completed manually by the academy owner before launch.',
    },
  ];
}

export function readinessSummary(items: ReadinessItem[]) {
  const ready = items.filter(item => item.ready).length;
  return {
    ready,
    total: items.length,
    percentage: items.length ? Math.round((ready / items.length) * 100) : 0,
    allReady: ready === items.length,
  };
}
