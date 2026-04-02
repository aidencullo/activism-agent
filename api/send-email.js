import { Resend } from 'resend';

const emailCounts = new Map();

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL;
  if (!resendKey || !fromEmail) {
    return res.status(503).json({ error: 'Email service not configured' });
  }

  const { to_email, to_name, subject, body, from_name, from_email } = req.body;

  if (!to_email || !subject || !body || !from_name || !from_email) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  // Simple rate limit: 5 emails per IP per cold-start window
  const ip = req.headers['x-forwarded-for'] || 'unknown';
  const count = emailCounts.get(ip) || 0;
  if (count >= 5) {
    return res.status(429).json({ error: 'Rate limit: max 5 emails per session' });
  }

  try {
    const resend = new Resend(resendKey);
    const result = await resend.emails.send({
      from: `${from_name} via Activism Agent <${fromEmail}>`,
      to: [to_email],
      replyTo: from_email,
      subject: subject,
      text: body
    });

    emailCounts.set(ip, count + 1);

    return res.status(200).json({ success: true, id: result.data?.id });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to send email' });
  }
}
