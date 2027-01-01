import { config } from "@/server/config";

export interface SystemStatus {
  appName: string;
  environment: string;
  allowSignup: boolean;
  bootstrapAdminConfigured: boolean;
  providers: {
    google: boolean;
    github: boolean;
    microsoft: boolean;
  };
  smtpConfigured: boolean;
  defaultCurrency: string;
  uploads: {
    maxUploadMb: number;
  };
  imports: {
    maxRows: number;
  };
  alertWindows: {
    maintenanceUpcomingDays: number;
    warrantyAlertDays: number;
    expiryAlertDays: number;
    vaccinationAlertDays: number;
  };
}

/**
 * Read-only, non-secret configuration summary for /admin/system. Only booleans
 * and plain numeric/string settings are returned — never credentials or URLs
 * that could contain secrets.
 */
export function getSystemStatus(): SystemStatus {
  return {
    appName: config.NEXT_PUBLIC_APP_NAME,
    environment: config.NODE_ENV,
    allowSignup: config.ALLOW_SIGNUP,
    bootstrapAdminConfigured: Boolean(config.INITIAL_ADMIN_EMAIL && config.INITIAL_ADMIN_PASSWORD),
    providers: {
      google: Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET),
      github: Boolean(config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET),
      microsoft: Boolean(
        config.MICROSOFT_CLIENT_ID &&
          config.MICROSOFT_CLIENT_SECRET &&
          config.MICROSOFT_TENANT_ID,
      ),
    },
    smtpConfigured: Boolean(config.SMTP_URL && config.MAIL_FROM),
    defaultCurrency: config.DEFAULT_CURRENCY,
    uploads: { maxUploadMb: config.MAX_UPLOAD_MB },
    imports: { maxRows: config.IMPORT_MAX_ROWS },
    alertWindows: {
      maintenanceUpcomingDays: config.MAINTENANCE_UPCOMING_DAYS,
      warrantyAlertDays: config.WARRANTY_ALERT_DAYS,
      expiryAlertDays: config.EXPIRY_ALERT_DAYS,
      vaccinationAlertDays: config.VACCINATION_ALERT_DAYS,
    },
  };
}
