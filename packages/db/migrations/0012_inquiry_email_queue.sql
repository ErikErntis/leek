CREATE TABLE inquiry_email_queue (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 message_id uuid NOT NULL REFERENCES inquiry_messages(id) ON DELETE CASCADE,
 recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 state text NOT NULL DEFAULT 'pending',
 attempts integer NOT NULL DEFAULT 0,
 available_at timestamptz NOT NULL DEFAULT now(),
 first_attempt_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT inquiry_email_queue_state_check CHECK (state IN ('pending', 'sent', 'failed')),
 CONSTRAINT inquiry_email_queue_message_recipient UNIQUE (message_id, recipient_id)
);
--> statement-breakpoint
CREATE INDEX inquiry_email_queue_pending_idx
 ON inquiry_email_queue (available_at, id) WHERE state = 'pending';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION leek_queue_inquiry_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.side = 'customer' AND NEW.id = NEW.inquiry_id THEN
  INSERT INTO inquiry_email_queue (message_id, recipient_id)
  SELECT NEW.id, membership.user_id
  FROM inquiries AS inquiry
  JOIN company_memberships AS membership ON membership.company_id = inquiry.company_id
  WHERE inquiry.id = NEW.inquiry_id AND membership.role = 'owner'
   AND membership.user_id <> inquiry.customer_id
  ON CONFLICT (message_id, recipient_id) DO NOTHING;
 ELSIF NEW.side = 'company' THEN
  -- The inquiry write locks the thread before adding a reply, so concurrent replies
  -- see a pending or recently sent notification and share it.
  INSERT INTO inquiry_email_queue (message_id, recipient_id)
  SELECT NEW.id, inquiry.customer_id
  FROM inquiries AS inquiry
  WHERE inquiry.id = NEW.inquiry_id AND NOT EXISTS (
   SELECT 1 FROM inquiry_messages AS message
   JOIN inquiry_email_queue AS email ON email.message_id = message.id
   WHERE message.inquiry_id = inquiry.id AND message.side = 'company'
    AND email.state IN ('pending', 'sent') AND email.created_at > now() - interval '5 minutes'
  )
  ON CONFLICT (message_id, recipient_id) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER inquiry_message_email AFTER INSERT ON inquiry_messages
 FOR EACH ROW EXECUTE FUNCTION leek_queue_inquiry_email();
