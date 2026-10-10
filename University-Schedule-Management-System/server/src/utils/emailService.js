// server/src/utils/emailService.js

/**
 * Simulates sending an email notification.
 * Replace with Nodemailer logic when you are ready to send real emails.
 */
export async function sendSystemEmail(to, subject, text) {
  try {
    console.log('\n=== MOCK EMAIL DISPATCHED ===');
    console.log(`To:      ${to}`);
    console.log(`Subject: ${subject}`);
    console.log(`Message: ${text}`);
    console.log('=============================\n');

    /* 
    // REAL EMAIL IMPLEMENTATION (Requires: npm install nodemailer)
    // Uncomment and configure this when moving to production:
    
    import nodemailer from 'nodemailer';
    
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    });

    await transporter.sendMail({
      from: `"GUC Advising System" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      text
    });
    */
    
    return true;
  } catch (error) {
    console.error('Email service failed:', error);
    throw error;
  }
}