-- Structured provider-attempt metadata. Existing billing rows retain their original cost and shape.
ALTER TABLE runs ADD COLUMN voice_attempt TEXT;
