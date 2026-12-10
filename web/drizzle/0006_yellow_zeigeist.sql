CREATE TABLE `clients` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`note` text,
	`anthropic_key_enc` text,
	`anthropic_key_last4` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
CREATE INDEX `clients_owner` ON `clients` (`owner_id`);--> statement-breakpoint
ALTER TABLE `api_keys` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `documents` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `documents` ADD `key_source` text;--> statement-breakpoint
CREATE INDEX `documents_user_client_created` ON `documents` (`user_id`,`client_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `users` ADD `key_policy` text;