import sgMail from '@sendgrid/mail';
import { config } from '../config/config';

export type MailMessage = {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  from?: string;
};

// Initialize providers lazily to avoid side-effects in tests
let sendgridInitialized = false;

function ensureSendgrid(): void {
  if (sendgridInitialized) return;
  const apiKey = config.email.sendgrid.apiKey || config.email.apiKey;
  if (!apiKey) {
    throw new Error('SendGrid API key is not configured');
  }
  sgMail.setApiKey(apiKey);
  sendgridInitialized = true;
}

export async function sendMail(msg: MailMessage): Promise<void> {
  const fromAddress = msg.from || config.email.sendgrid.fromEmail || config.email.fromAddress || 'noreply@example.com';
  const provider = (config.email.provider || 'sendgrid').toLowerCase();
  
  // If we have SendGrid API key, force SendGrid provider
  if (config.email.sendgrid.apiKey || config.email.apiKey) {
    ensureSendgrid();
    await sgMail.send({
      to: msg.to,
      from: {
        email: fromAddress,
        name: config.email.sendgrid.fromName || 'PayToday Events',
      },
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    } as any);
    return;
  }

  switch (provider) {
    case 'sendgrid': {
      ensureSendgrid();
      await sgMail.send({
        to: msg.to,
        from: {
          email: fromAddress,
          name: config.email.sendgrid.fromName || 'PayToday Events',
        },
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      } as any);
      return;
    }
    case 'smtp': {
      // Future: implement SMTP via nodemailer
      throw new Error('SMTP provider not implemented yet');
    }
    default: {
      // Default to SendGrid for now
      ensureSendgrid();
      await sgMail.send({
        to: msg.to,
        from: {
          email: fromAddress,
          name: config.email.sendgrid.fromName || 'PayToday Events',
        },
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      } as any);
    }
  }
}


