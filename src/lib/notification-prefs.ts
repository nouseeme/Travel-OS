export interface EmailNotificationPreferences {
  task: boolean;
  journey: boolean;
  finance: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: EmailNotificationPreferences = {
  task: true,
  journey: true,
  finance: true,
};

export type NotificationCategory = keyof EmailNotificationPreferences;

export function normalizeNotificationPreferences(
  raw: unknown,
): EmailNotificationPreferences {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    task: typeof obj.task === "boolean" ? obj.task : true,
    journey: typeof obj.journey === "boolean" ? obj.journey : true,
    finance: typeof obj.finance === "boolean" ? obj.finance : true,
  };
}
