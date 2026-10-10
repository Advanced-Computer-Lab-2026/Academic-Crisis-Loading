import nodemailer from 'nodemailer';

let transporter;

function mailUser() {
  return process.env.EMAIL_USER || process.env.MAIL_USER;
}

function mailPassword() {
  return (process.env.EMAIL_PASS || process.env.EMAIL_PASSWORD || '').replace(/\s+/g, '');
}

function shouldSkipRealEmail() {
  return process.env.NODE_ENV === 'test' && process.env.SEND_REAL_EMAILS_IN_TESTS !== 'true';
}

function getTransporter() {
  if (transporter) return transporter;

  const user = mailUser();
  const pass = mailPassword();
  if (!user || !pass) {
    throw new Error('Email is not configured. Set EMAIL_USER and EMAIL_PASS in server/.env.');
  }

  const host = process.env.EMAIL_HOST || process.env.SMTP_HOST;
  const port = Number(process.env.EMAIL_PORT || process.env.SMTP_PORT || 465);
  const secure = String(process.env.EMAIL_SECURE ?? process.env.SMTP_SECURE ?? 'true') === 'true';

  transporter = nodemailer.createTransport(host ? {
    host,
    port,
    secure,
    auth: { user, pass }
  } : {
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: { user, pass }
  });

  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  if (shouldSkipRealEmail()) {
    return { accepted: [to], messageId: 'email-skipped-in-test' };
  }

  const user = mailUser();
  const fromName = process.env.EMAIL_FROM_NAME || 'Academic Crisis Loading';
  const from = process.env.EMAIL_FROM || `"${fromName}" <${user}>`;

  return getTransporter().sendMail({ from, to, subject, text, html });
}

export async function sendSystemEmail(to, subject, text, html) {
  return sendMail({ to, subject, text, html });
}

export async function sendPasswordResetOtpEmail(email, name, otp) {
  const greeting = name ? `Hello ${name},` : 'Hello,';
  const text = `${greeting}\n\nYour GUC password reset one-time password is ${otp}. It expires in 10 minutes.\n\nIf you did not request this reset, you can ignore this email.\n\nBest regards,\nAcademic Crisis Loading Team`;
  const html = `<p>${greeting}</p><p>Your GUC password reset one-time password is <strong>${otp}</strong>.</p><p>It expires in 10 minutes.</p><p>If you did not request this reset, you can ignore this email.</p><p>Best regards,<br>Academic Crisis Loading Team</p>`;

  return sendMail({
    to: email,
    subject: 'Your GUC password reset OTP',
    text,
    html
  });
}

export async function sendAdvisorAddedEmail(email, name) {
  const displayName = name || 'Advisor';
  return sendMail({
    to: email,
    subject: 'Added to the Advising System',
    text: `Hello ${displayName},\n\nYou have been added as an Advisor to the advising system. You now have access to view and manage assigned advising students.\n\nBest regards,\nAcademic Crisis Loading Team`,
    html: `<p>Hello ${displayName},</p><p>You have been added as an <strong>Advisor</strong> to the advising system. You now have access to view and manage assigned advising students.</p><p>Best regards,<br>Academic Crisis Loading Team</p>`
  });
}

export async function sendAdvisorRemovedEmail(email, name) {
  const displayName = name || 'Advisor';
  return sendMail({
    to: email,
    subject: 'Removed from the Advising System',
    text: `Hello ${displayName},\n\nYou have been removed from the advising system. You will no longer have advising-system access.\n\nBest regards,\nAcademic Crisis Loading Team`,
    html: `<p>Hello ${displayName},</p><p>You have been removed from the advising system. You will no longer have advising-system access.</p><p>Best regards,<br>Academic Crisis Loading Team</p>`
  });
}
