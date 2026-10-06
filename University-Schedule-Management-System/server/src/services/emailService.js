import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: process.env.EMAIL_PORT,
  secure: process.env.EMAIL_SECURE === 'true',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

export async function sendAdvisorAddedEmail(email, name) {
  const mailOptions = {
    from: `"Academic Crisis Loading" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: 'Welcome to the Advisor System!',
    text: `Hello ${name},\n\nYou have been added as an Advisor to the advising system. You now have access to view and manage your assigned students.\n\nBest regards,\nAcademic Crisis Loading Team`,
    html: `<p>Hello ${name},</p><p>You have been added as an <b>Advisor</b> to the advising system. You now have access to view and manage your assigned students.</p><p>Best regards,<br>Academic Crisis Loading Team</p>`,
  };

  return transporter.sendMail(mailOptions);
}

export async function sendAdvisorRemovedEmail(email, name) {
  const mailOptions = {
    from: `"Academic Crisis Loading" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: 'Advisor Access Removed',
    text: `Hello ${name},\n\nYour Advisor access to the advising system has been removed. You will no longer be able to view assigned students.\n\nBest regards,\nAcademic Crisis Loading Team`,
    html: `<p>Hello ${name},</p><p>Your <b>Advisor</b> access to the advising system has been removed. You will no longer be able to view assigned students.</p><p>Best regards,<br>Academic Crisis Loading Team</p>`,
  };

  return transporter.sendMail(mailOptions);
}
