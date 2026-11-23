export interface LegalSection {
  id: string;
  title: string;
  content: string[];
  subsections?: { title: string; points: string[] }[];
}

export const SUPPORT_INFO = {
  email: 'alconsults85@gmail.com',
  businessHours: 'Monday – Friday, 9:00 AM – 5:00 PM WAT (UTC+1)',
  responseTarget: 'Within 1 business day (priority response during month-end payroll week)',
  whatsappStatus: 'Dedicated WhatsApp Business support is provided to licensed organizations upon onboarding (request access via email).',
} as const;

export const PRIVACY_POLICY: {
  title: string;
  lastUpdated: string;
  introduction: string;
  sections: LegalSection[];
} = {
  title: "Privacy Policy",
  lastUpdated: "November 2026",
  introduction:
    "This Privacy Policy describes how Payroll Pro (\"we\", \"our\", or \"the Software\") processes, stores, and protects organizational information, employee records, and payroll data. We operate under the principle of data minimization and recognize that payroll information is highly confidential.",
  sections: [
    {
      id: "scope-ownership",
      title: "1. Scope and Data Ownership",
      content: [
        "Your organization maintains full and exclusive ownership of all corporate profiles, employee records, salary structures, tax declarations, and financial transactions entered into Payroll Pro.",
        "Payroll Pro operates solely as a software utility and data processor. We do not sell, rent, monetize, or disclose your corporate or employee data to any third parties or advertising services.",
        "You retain the right to export, backup, or permanently erase your data from the application at any time without restriction."
      ]
    },
    {
      id: "data-collected",
      title: "2. Categories of Data Processed",
      content: [
        "To perform payroll calculations, generate payslips, and produce statutory reports, the software processes the following categories of information:"
      ],
      subsections: [
        {
          title: "Company Information",
          points: [
            "Entity name, registration number, registered business address, official phone number, and administrative contact email.",
            "Company logos and custom payslip branding assets.",
            "Local workspace protection credentials, including encrypted passwords and recovery configurations."
          ]
        },
        {
          title: "Employee Identification and Contact Details",
          points: [
            "Full legal names, employee codes, job titles, department assignments, and employment categories.",
            "Work and personal email addresses, telephone numbers, and state of residence.",
            "Employment start dates, contract periods, and tenure records."
          ]
        },
        {
          title: "Compensation, Banking, and Loan Records",
          points: [
            "Gross salary emoluments and itemized allowance breakdowns (Basic, Housing, Transport, Other).",
            "Annual rent declarations used for statutory rent relief computations.",
            "Bank names and account numbers for salary disbursement schedules.",
            "Internal staff loan records, repayment tenors, monthly deduction schedules, and balance histories."
          ]
        },
        {
          title: "Statutory Tax and Pension Identifiers",
          points: [
            "State Internal Revenue Service (SIRS) Taxpayer Identification Numbers (TIN / PAYE ID).",
            "National Pension Commission (PenCom) Retirement Savings Account (RSA) PINs.",
            "Pension Fund Administrator (PFA) designations and voluntary contribution amounts."
          ]
        }
      ]
    },
    {
      id: "biometrics-security",
      title: "3. Device Security and Authentication",
      content: [
        "Biometric Authentication: Where supported and enabled, Payroll Pro interfaces with device hardware biometrics (Windows Hello, Touch ID, Apple Face ID, or Android Biometrics) through the standard WebAuthn API.",
        "Zero Biometric Transmission: Biometric measurements, fingerprint images, and facial geometry never leave your local device and are never transmitted to our servers or any cloud service. Authentication is performed entirely by the host operating system's Secure Enclave or Trusted Platform Module (TPM).",
        "Session Inactivity Locking: To prevent unauthorized physical access, users may configure an auto-lock interval (1 to 30 minutes). When triggered, access requires re-authentication via PIN, password, or biometrics."
      ]
    },
    {
      id: "ndpa-data-residency",
      title: "4. NDPA (Nigeria Data Protection Act) Compliance & Data Residency",
      content: [
        "Payroll Pro is designed to help organizations align with the Nigeria Data Protection Act (NDPA, 2023) and data minimization principles. Under the NDPA, your organization acts as the Data Controller for employee records, while Payroll Pro acts solely as a software tool / Data Processor.",
        "Where Your Data Lives:"
      ],
      subsections: [
        {
          title: "Local Device Storage (Offline & Cache)",
          points: [
            "All active company records, employee rosters, and payroll snapshots are stored locally on your Windows PC or Android device using IndexedDB and local application storage.",
            "In standalone offline mode, 100% of your payroll data remains exclusively on your physical device—no payroll records are transmitted over the internet."
          ]
        },
        {
          title: "Customer Cloud Region (Optional Supabase Sync)",
          points: [
            "When cloud synchronization is enabled, payroll data is stored in your organization's configured Supabase PostgreSQL database in the cloud region chosen when that Supabase project was created (for example, eu-west-1, eu-central-1, or us-east-1).",
            "All cloud synchronization traffic is encrypted in transit via TLS 1.3 and encrypted at rest (AES-256) by the database host.",
            "Organizations subject to strict cross-border data transfer rules under the NDPA are responsible for selecting an approved Supabase database region and maintaining appropriate employee privacy notices."
          ]
        },
        {
          title: "Backup & Data Export Steps",
          points: [
            "To back up your records at any time, open Settings → Excel Sync (or File → Export to Excel) and run a Quick Export (.xlsx) to save a complete local workbook of staff, allowances, bank details, and payroll runs.",
            "Historical locked payroll runs can also be exported as PDF payslips and statutory schedules from Account Reports / Payroll Run."
          ]
        },
        {
          title: "Permanent Data Deletion Steps",
          points: [
            "Single Employee Erasure: Open Staff Directory, select the employee record, and choose Delete to remove the record from active rosters (or Exit to retain historical audit compliance).",
            "Workspace Wipe / Reset: Administrators can open Settings → System Reset to permanently clear employees, loans, snapshots, or an entire company workspace from local storage and connected cloud tables.",
            "Cloud Disconnect & Local Removal: Administrators can disconnect Supabase under Settings → Cloud Sync, delete the company project directly in the Supabase dashboard, and uninstall the Desktop/Android app to purge all local device data."
          ]
        }
      ]
    },
    {
      id: "access-control",
      title: "5. Role-Based Permissions and Audit Logging",
      content: [
        "Access to functions within Payroll Pro is governed by three primary roles:",
        "• Administrator: Full management rights over workspaces, operator credentials, salary configuration, and data deletion.",
        "• Payroll Officer: Operational rights to manage staff rosters, input monthly variables, apply loan deductions, and generate payslips.",
        "• Auditor: Read-only inspection rights to examine historical snapshots, audit logs, and compliance schedules without editing capabilities.",
        "Audit Logging: Material actions—including finalizing or unlocking payroll periods, modifying employee salaries, and altering tax configuration—are automatically recorded with timestamp, operator identity, and description of change."
      ]
    },
    {
      id: "retention-deletion",
      title: "6. Data Retention and Session Disposal",
      content: [
        "Retention Control: Your organization controls how long payroll snapshots and employee histories are retained to satisfy statutory tax and labor record-keeping periods.",
        "Session Disposal: Signing out clears active authentication sessions on the device and terminates active realtime synchronization channels."
      ]
    },
    {
      id: "statutory-contact",
      title: "7. Privacy Inquiries and Support Contact",
      content: [
        `For privacy inquiries, NDPA compliance documentation, or data-deletion assistance, administrators may contact our support desk at ${SUPPORT_INFO.email}.`,
        `Support Hours: ${SUPPORT_INFO.businessHours}. Standard response time: ${SUPPORT_INFO.responseTarget}.`
      ]
    }
  ]
};

export const TERMS_OF_SERVICE: {
  title: string;
  lastUpdated: string;
  introduction: string;
  sections: LegalSection[];
} = {
  title: "Terms of Service",
  lastUpdated: "November 2026",
  introduction:
    "These Terms of Service (\"Terms\") govern the use of the Payroll Pro Desktop and Mobile applications. By installing, launching, or using the Software, you agree to these Terms on behalf of your organization.",
  sections: [
    {
      id: "license-grant",
      title: "1. License Grant and Permitted Use",
      content: [
        "Payroll Pro grants you a non-exclusive, non-transferable license to install and use the software for your organization's internal payroll processing and workforce administration.",
        "Multi-Workspace Management: You may create and administer multiple distinct company workspaces within the application, subject to your organization's internal controls and active license tier.",
        "Restrictions: You may not decompile, reverse-engineer, disassemble, modify, or create derivative works of the software computational engine, nor redistribute the software for unauthorized commercial resale."
      ]
    },
    {
      id: "user-obligations",
      title: "2. User Obligations and Account Security",
      content: [
        "Credential Security: The customer is solely responsible for maintaining the confidentiality of master administrator passwords, PINs, 2FA backup codes, and security question answers. We cannot recover accounts if all administrative recovery keys and answers are lost.",
        "Authorized Access: The customer agrees to maintain an accurate roster of authorized operators and promptly revoke credentials for departed or reassigned personnel.",
        "Accuracy of Information: The customer is responsible for ensuring that all employee data, gross compensation values, and banking details entered into the system are accurate and lawful."
      ]
    },
    {
      id: "statutory-disclaimer",
      title: "3. Calculation Engines and Statutory Tax & Pension Liability Disclaimer",
      content: [
        "Configurable Calculation Templates: Payroll Pro provides configurable payroll, PAYE, and pension computation templates based on Nigerian statutory frameworks (including the Personal Income Tax Act as amended, Finance/Tax Acts, Pension Reform Act 2014, and NHF provisions).",
        "No Tax, Legal, or Accounting Advice: Payroll Pro is an administrative software utility and does NOT provide legal, tax, or certified public accounting advice. Statutory tax brackets, relief rules, minimum wage thresholds, and pension rates (such as 8% employee / 10% employer contributions) are subject to legislative and regulatory changes.",
        "Mandatory Customer Verification Before Remittance: The customer and employer are SOLELY and LEGALLY responsible for reviewing and verifying all statutory PAYE tax rates, pension percentages, relief allowances, deductions, and computed figures in Settings → Tax & Variables and in each monthly Payroll Run BEFORE disbursing salaries or remitting funds to any government authority or Pension Fund Administrator (including State IRS, FIRS, PenCom, or PFAs).",
        "No Liability for Remittance Discrepancies: Payroll Pro and its developers accept zero liability for under-deductions, over-deductions, miscalculated tax/pension filings, bank transfer errors, late remittance penalties, interest charges, or regulatory audits arising from unverified tax/pension configurations or user data inputs."
      ]
    },
    {
      id: "offline-continuity",
      title: "4. Offline Operations and Data Synchronization",
      content: [
        "Offline Availability: The software provides an offline-first architecture designed to allow continuous salary computation during network interruptions.",
        "Synchronization: When cloud synchronization is enabled, users acknowledge that network latency or database connectivity interruptions may temporarily delay real-time synchronization between devices.",
        "Payroll Finalization: Finalizing and locking a monthly payroll run creates an immutable historical snapshot. Unlocking a finalized run requires administrative authority and creates an audit log entry."
      ]
    },
    {
      id: "loan-management",
      title: "5. Employee Loans, Contributions, and Salary Advances",
      content: [
        "The software provides tracking facilities for internal staff loans, equipment advances, cooperative contributions, and salary deductions.",
        "Agreements to issue loans, collect cooperative savings, and make deductions from employee remuneration exist strictly between the employer, the cooperative, and the employee. Payroll Pro is not party to such agreements and assumes no responsibility for employment disputes or uncollected balances."
      ]
    },
    {
      id: "limitation-liability",
      title: "6. Limitation of Liability and Disclaimers",
      content: [
        "To the maximum extent permitted by applicable law, Payroll Pro is provided \"as is\" and \"as available\" without warranties of any kind, whether express, implied, or statutory.",
        "In no event shall Payroll Pro or its contributors be liable for any direct, indirect, incidental, punitive, or consequential damages (including lost profits, statutory tax or pension penalties, banking delays, business interruption, or hardware issues) arising from the use or inability to use the software."
      ]
    },
    {
      id: "intellectual-property",
      title: "7. Intellectual Property",
      content: [
        "All software code, user interface designs, payslip templates, icons, and documentation are the intellectual property of Payroll Pro.",
        "Nothing in these Terms grants the customer ownership of the software. All rights not expressly granted are reserved."
      ]
    },
    {
      id: "termination-governing",
      title: "8. Termination and Governing Law",
      content: [
        "Termination: The customer may discontinue use of the software at any time by exporting their data and uninstalling the application.",
        "Survival: Provisions regarding proprietary rights, statutory tax and pension disclaimers, limitation of liability, and governing law survive termination.",
        "Governing Law: These Terms are governed by the laws of the Federal Republic of Nigeria, and disputes shall first be addressed through good-faith negotiation."
      ]
    },
    {
      id: "support-contact",
      title: "9. Support Channel and Official Contact",
      content: [
        `Official Support Email: ${SUPPORT_INFO.email}`,
        `Support Hours: ${SUPPORT_INFO.businessHours}`,
        `Target Response Time: ${SUPPORT_INFO.responseTarget}`,
        SUPPORT_INFO.whatsappStatus
      ]
    }
  ]
};
