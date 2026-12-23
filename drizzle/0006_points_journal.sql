CREATE TABLE `member_accounts` (
	`clerk_user_id` text PRIMARY KEY NOT NULL,
	`account_created_at` text NOT NULL,
	`first_seen_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `point_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`clerk_user_id` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL,
	`receipt` text,
	`sent_at` text
);
--> statement-breakpoint
CREATE TABLE `point_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`reference` text NOT NULL,
	`clerk_user_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`note` text,
	`resource` text NOT NULL,
	`resource_id` integer,
	`created_at` text NOT NULL,
	`batch_id` text,
	FOREIGN KEY (`batch_id`) REFERENCES `point_batches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `point_entries_reference_idx` ON `point_entries` (`reference`);--> statement-breakpoint
CREATE INDEX `point_entries_member_idx` ON `point_entries` (`clerk_user_id`,`batch_id`);--> statement-breakpoint
CREATE INDEX `point_entries_resource_idx` ON `point_entries` (`resource`,`resource_id`);--> statement-breakpoint
CREATE TABLE `point_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `point_sync_members` (
	`clerk_user_id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'ready' NOT NULL,
	`linked_at` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer DEFAULT 0 NOT NULL,
	`claim_id` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`error_code` text
);
--> statement-breakpoint
INSERT INTO `point_settings` (`key`, `value`) VALUES ('journal_started_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
