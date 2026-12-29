export type CurrencyConversionMode = 'none' | 'irr_to_irt' | 'irt_to_irr';

export type MigrationTargetModuleId =
  | 'products'
  | 'customers'
  | 'suppliers'
  | 'invoices'
  | 'purchase_invoices'
  | 'chart_of_accounts';

export interface IranianSoftwarePreset {
  id: string;
  nameFa: string;
  category: 'accounting' | 'retail' | 'cloud' | 'general';
  shortDescription: string;
  supportedFormats: string[];
  supportsSqlServerExtractor: boolean;
  defaultCurrencyConversion: CurrencyConversionMode;
  exportStepsFa: string[];
  recommendedOrder: MigrationTargetModuleId[];
  columnAliasesByModule: Partial<Record<MigrationTargetModuleId, Record<string, string[]>>>;
  defaultDuplicateFieldsByModule: Partial<Record<MigrationTargetModuleId, string[]>>;
}

export const MIGRATION_MODULE_LABELS_FA: Record<MigrationTargetModuleId, string> = {
  products: 'کالاها و خدمات',
  customers: 'مشتریان و مانده اول دوره',
  suppliers: 'تأمین‌کنندگان',
  invoices: 'فاکتورهای فروش',
  purchase_invoices: 'فاکتورهای خرید',
  chart_of_accounts: 'جدول حساب‌ها',
};

export const IRANIAN_SOFTWARE_PRESETS: IranianSoftwarePreset[] = [
  {
    id: 'mahak',
    nameFa: 'محک',
    category: 'accounting',
    shortDescription: 'نرم‌افزار حسابداری و فروشگاهی محک (پشتیبانی از خروجی اکسل، CSV و بکاپ SQL Server)',
    supportedFormats: ['XLSX', 'CSV', 'SQL', 'BAK*'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در محک وارد منوی «اطلاعات پایه» ← «کالاها / اشخاص» شوید و از لیست روی آیکون خروجی اکسل کلیک کنید.',
      'برای فاکتورهای فروش و خرید، از منوی «گزارشات» ← «مرور فاکتورها» بازه دلخواه را انتخاب و به اکسل خروجی بگیرید.',
      'اگر حجم اطلاعات شما بسیار زیاد است و خروجی اکسل کند می‌شود، اسکریپت استخراج امن فقط‌خواندنی (Read-Only) را از پایین دانلود کنید.',
    ],
    recommendedOrder: ['products', 'customers', 'suppliers', 'invoices', 'purchase_invoices', 'chart_of_accounts'],
    columnAliasesByModule: {
      products: {
        name: ['نام کالا', 'شرح کالا', 'عنوان کالا', 'ProductName', 'Name'],
        manual_code: ['کد کالا', 'کد فنی', 'ProductCode', 'Code'],
        barcode: ['بارکد', 'Barcode'],
        sell_price: ['قیمت فروش', 'فی فروش', 'مبلغ فروش', 'SellPrice', 'Price'],
        buy_price: ['قیمت خرید', 'فی خرید', 'BuyPrice'],
        stock: ['موجودی', 'موجودی اول دوره', 'تعداد موجودی', 'Stock', 'Qty'],
        main_unit: ['واحد', 'واحد شمارش', 'واحد اصلی', 'Unit'],
        category: ['گروه کالا', 'دسته‌بندی', 'Category'],
      },
      customers: {
        full_name: ['نام شخص', 'نام و نام خانوادگی', 'عنوان', 'PersonName', 'Name'],
        mobile_1: ['موبایل', 'تلفن همراه', 'همراه', 'Mobile'],
        phone: ['تلفن', 'تلفن ثابت', 'Phone', 'Tel'],
        legacy_contact_code: ['کد شخص', 'کد تفصیلی', 'PersonCode', 'Code'],
        national_code: ['کد ملی', 'شناسه ملی', 'NationalCode'],
        address: ['آدرس', 'نشانی', 'Address'],
        previous_system_balance_total: ['مانده حساب', 'مانده اول دوره', 'بدهکار/بستانکار', 'Balance'],
      },
      suppliers: {
        business_name: ['نام تامین‌کننده', 'نام شخص', 'عنوان', 'Name'],
        mobile_1: ['موبایل', 'تلفن همراه', 'Mobile'],
        legacy_contact_code: ['کد شخص', 'کد تفصیلی', 'PersonCode'],
        previous_system_balance_total: ['مانده حساب', 'مانده اول دوره', 'Balance'],
      },
      invoices: {
        legacy_invoice_number: ['شماره فاکتور', 'شماره سند', 'InvoiceNo', 'Code'],
        invoice_date: ['تاریخ فاکتور', 'تاریخ', 'Date', 'InvoiceDate'],
        customer_id: ['نام مشتری', 'نام شخص', 'خریدار', 'Customer'],
      },
    },
    defaultDuplicateFieldsByModule: {
      products: ['manual_code'],
      customers: ['legacy_contact_code'],
      suppliers: ['legacy_contact_code'],
      invoices: ['legacy_invoice_number'],
    },
  },
  {
    id: 'sepidar',
    nameFa: 'سپیدار سیستم',
    category: 'accounting',
    shortDescription: 'سیستم مالی و بازرگانی سپیدار (خروجی اکسل یا استخراج امن از SQL Server)',
    supportedFormats: ['XLSX', 'CSV', 'SQL', 'BAK*'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در سپیدار وارد لیست «کالاها و خدمات»، «طرف‌های حساب» و «فاکتورهای فروش» شوید.',
      'روی جدول راست‌کلیک کرده و گزینهٔ «ارسال به اکسل» را انتخاب کنید (دقت کنید سپیدار معمولاً مبالغ را به ریال ذخیره می‌کند).',
      'برای انتقال کامل و سریع دیتابیس حجیم، می‌توانید از اسکریپت استخراج امن فقط‌خواندنی از بکاپ `.bak` استفاده کنید.',
    ],
    recommendedOrder: ['chart_of_accounts', 'products', 'customers', 'suppliers', 'invoices', 'purchase_invoices'],
    columnAliasesByModule: {
      products: {
        name: ['عنوان', 'عنوان کالا', 'نام کالا', 'Title'],
        manual_code: ['کد', 'کد کالا', 'Code'],
        sell_price: ['فی فروش', 'قیمت فروش', 'نرخ فروش', 'SalePrice'],
        buy_price: ['فی خرید', 'قیمت خرید', 'نرخ خرید'],
        stock: ['موجودی', 'مقدار موجودی', 'Quantity'],
        main_unit: ['واحد سنجش', 'واحد', 'UnitTitle'],
      },
      customers: {
        full_name: ['عنوان', 'نام طرف حساب', 'نام', 'Title', 'DLTitle'],
        legacy_contact_code: ['کد', 'کد تفصیلی', 'کد طرف حساب', 'DLCode', 'Code'],
        mobile_1: ['تلفن همراه', 'موبایل', 'Mobile'],
        phone: ['تلفن', 'Phone'],
        national_code: ['کد ملی / شناسه ملی', 'شناسه ملی', 'کد ملی', 'EconomicCode'],
        previous_system_balance_total: ['مانده', 'مانده ریالی', 'مانده اول دوره', 'Balance'],
      },
      chart_of_accounts: {
        code: ['کد', 'کد حساب', 'AccountCode', 'Code'],
        name: ['عنوان', 'نام حساب', 'AccountTitle', 'Title'],
      },
      invoices: {
        legacy_invoice_number: ['شماره', 'شماره فاکتور', 'Number'],
        invoice_date: ['تاریخ', 'تاریخ فاکتور', 'Date'],
        customer_id: ['طرف حساب', 'مشتری', 'Title'],
      },
    },
    defaultDuplicateFieldsByModule: {
      products: ['manual_code'],
      customers: ['legacy_contact_code'],
      suppliers: ['legacy_contact_code'],
      invoices: ['legacy_invoice_number'],
      chart_of_accounts: ['code'],
    },
  },
  {
    id: 'holoo',
    nameFa: 'هلو (و APEX)',
    category: 'accounting',
    shortDescription: 'نرم‌افزار حسابداری هلو در نسخه‌های فروشگاهی، شرکتی و APEX',
    supportedFormats: ['XLSX', 'CSV', 'SQL', 'BAK*'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در هلو وارد منوی «گزارشات» ← «لیست کالاها» و «لیست طرف‌حساب‌ها» شوید.',
      'گزینهٔ «ارسال به Excel» را بزنید و فایل را ذخیره کنید.',
      'برای فایل‌های بکاپ `.bak` یا دیتابیس حجیم، اسکریپت استخراج امن فقط‌خواندنی را دانلود و اجرا کنید.',
    ],
    recommendedOrder: ['products', 'customers', 'suppliers', 'invoices', 'purchase_invoices'],
    columnAliasesByModule: {
      products: {
        name: ['نام کالا', 'A_Name', 'کالا'],
        manual_code: ['کد کالا', 'A_Code', 'کد'],
        sell_price: ['قیمت فروش', 'Sel_Price', 'فی فروش'],
        buy_price: ['قیمت خرید', 'Buy_Price', 'فی خرید'],
        stock: ['موجودی', 'Few', 'تعداد'],
        barcode: ['بارکد', 'A_Barcode'],
      },
      customers: {
        full_name: ['نام طرف حساب', 'C_Name', 'نام'],
        legacy_contact_code: ['کد طرف حساب', 'C_Code', 'کد'],
        mobile_1: ['موبایل', 'C_Mobile', 'همراه'],
        phone: ['تلفن', 'C_Tel'],
        previous_system_balance_total: ['مانده', 'Mandeh', 'مانده اول دوره'],
      },
    },
    defaultDuplicateFieldsByModule: {
      products: ['manual_code'],
      customers: ['legacy_contact_code'],
    },
  },
  {
    id: 'baran',
    nameFa: 'باران (و باران ۳۶۰)',
    category: 'retail',
    shortDescription: 'سیستم فروشگاهی، پوشاک و رستورانی باران برای انتقال کالا، مشتری و سوابق خرید',
    supportedFormats: ['XLSX', 'CSV', 'SQL', 'BAK*'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در باران وارد بخش «گزارشات فروشگاهی / باشگاه مشتریان» شوید.',
      'لیست کالاها، بارکدها، مشتریان و فاکتورهای صندوق را به اکسل (XLSX) خروجی بگیرید.',
      'در صورت داشتن بکاپ SQL Server، اسکریپت استخراج فقط‌خواندنی را اجرا کنید.',
    ],
    recommendedOrder: ['products', 'customers', 'invoices', 'purchase_invoices'],
    columnAliasesByModule: {
      products: {
        name: ['نام کالا', 'عنوان کالا', 'نام محصول'],
        manual_code: ['کد کالا', 'کد محصول'],
        barcode: ['بارکد', 'کد بارکد'],
        sell_price: ['قیمت فروش', 'قیمت مصرف‌کننده'],
        stock: ['موجودی', 'موجودی کل'],
      },
      customers: {
        full_name: ['نام مشتری', 'نام مشترک', 'نام و نام خانوادگی'],
        mobile_1: ['شماره همراه', 'موبایل', 'شماره تماس'],
        legacy_contact_code: ['کد اشتراک', 'کد مشتری'],
      },
    },
    defaultDuplicateFieldsByModule: {
      products: ['manual_code'],
      customers: ['mobile_1'],
    },
  },
  {
    id: 'hesabfa',
    nameFa: 'حسابفا',
    category: 'cloud',
    shortDescription: 'حسابداری آنلاین و ابری حسابفا (خروجی تمیز اکسل/CSV)',
    supportedFormats: ['XLSX', 'CSV', 'JSON'],
    supportsSqlServerExtractor: false,
    defaultCurrencyConversion: 'none',
    exportStepsFa: [
      'در حسابفا از منوی «اشخاص» ← «دریافت خروجی اکسل» و از منوی «کالاها و خدمات» ← «خروجی اکسل» را بزنید.',
      'برای فاکتورهای فروش و خرید نیز از صفحهٔ فهرست فاکتورها خروجی اکسل بگیرید.',
      'واحد پولی حسابفا را هنگام ورود چک کنید (اگر حسابفا روی ریال است، تبدیل ریال به تومان را روشن کنید).',
    ],
    recommendedOrder: ['products', 'customers', 'suppliers', 'invoices', 'purchase_invoices', 'chart_of_accounts'],
    columnAliasesByModule: {
      products: {
        name: ['نام', 'نام کالا', 'عنوان'],
        manual_code: ['کد', 'کد حسابداری'],
        barcode: ['بارکد'],
        sell_price: ['قیمت فروش'],
        buy_price: ['قیمت خرید'],
        stock: ['موجودی'],
      },
      customers: {
        full_name: ['نام', 'نام نمایشی', 'نام و نام خانوادگی'],
        legacy_contact_code: ['کد', 'کد شخص'],
        mobile_1: ['موبایل', 'تلفن همراه'],
        email: ['ایمیل'],
        national_code: ['کد ملی'],
        previous_system_balance_total: ['مانده حساب', 'مانده'],
      },
    },
    defaultDuplicateFieldsByModule: {
      products: ['manual_code'],
      customers: ['legacy_contact_code'],
    },
  },
  {
    id: 'dasht',
    nameFa: 'دشت (همکاران سیستم)',
    category: 'retail',
    shortDescription: 'نرم‌افزار فروشگاهی دشت برای فروشگاه‌ها و پخش خرد',
    supportedFormats: ['XLSX', 'CSV', 'SQL', 'BAK*'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در نرم‌افزار دشت از بخش تعاریف کالا و طرف‌حساب‌ها خروجی Excel بگیرید.',
      'برای سوابق فاکتورهای حجیم از گزارش فروش دوره‌ای خروجی اکسل یا اسکریپت استخراج SQL Server استفاده کنید.',
    ],
    recommendedOrder: ['products', 'customers', 'invoices', 'purchase_invoices'],
    columnAliasesByModule: {
      products: { name: ['نام کالا', 'عنوان'], manual_code: ['کد کالا', 'کد'], sell_price: ['قیمت فروش', 'فی'] },
      customers: { full_name: ['نام مشتری', 'عنوان'], mobile_1: ['همراه', 'موبایل'] },
    },
    defaultDuplicateFieldsByModule: { products: ['manual_code'], customers: ['mobile_1'] },
  },
  {
    id: 'parsian',
    nameFa: 'پارسیان',
    category: 'retail',
    shortDescription: 'نرم‌افزار حسابداری و فروشگاهی پارسیان',
    supportedFormats: ['XLSX', 'CSV', 'MDB*'],
    supportsSqlServerExtractor: false,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در پارسیان وارد لیست کالاها و مشتریان شوید و خروجی اکسل ذخیره کنید.',
      'اگر دیتابیس پارسیان شما با پسوند MDB است، ابتدا جداول را از Access به CSV/Excel تبدیل کنید.',
    ],
    recommendedOrder: ['products', 'customers', 'suppliers', 'invoices'],
    columnAliasesByModule: {
      products: { name: ['نام کالا'], manual_code: ['کد کالا'], sell_price: ['قیمت فروش'] },
      customers: { full_name: ['نام'], mobile_1: ['موبایل', 'تلفن همراه'] },
    },
    defaultDuplicateFieldsByModule: { products: ['manual_code'], customers: ['mobile_1'] },
  },
  {
    id: 'ghias',
    nameFa: 'قیاس',
    category: 'accounting',
    shortDescription: 'نرم‌افزار حسابداری قیاس',
    supportedFormats: ['XLSX', 'CSV', 'SQL', 'BAK*'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در قیاس لیست کالا، اشخاص و مرور فاکتورها را به اکسل خروجی بگیرید.',
      'یا از بکاپ SQL Server با اسکریپت استخراج فقط‌خواندنی خروجی CSV بسازید.',
    ],
    recommendedOrder: ['products', 'customers', 'suppliers', 'invoices', 'purchase_invoices'],
    columnAliasesByModule: {
      products: { name: ['نام کالا', 'شرح'], manual_code: ['کد کالا'], sell_price: ['قیمت فروش'] },
      customers: { full_name: ['نام شخص', 'نام'], legacy_contact_code: ['کد شخص'], mobile_1: ['موبایل'] },
    },
    defaultDuplicateFieldsByModule: { products: ['manual_code'], customers: ['legacy_contact_code'] },
  },
  {
    id: 'parmis',
    nameFa: 'پارمیس',
    category: 'accounting',
    shortDescription: 'نرم‌افزار حسابداری پارمیس استار و پارمیس ابری',
    supportedFormats: ['XLSX', 'CSV', 'SQL', 'BAK*'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'irr_to_irt',
    exportStepsFa: [
      'در پارمیس وارد منوی کالا، اشخاص و فاکتورها شوید و خروجی اکسل/CSV ذخیره کنید.',
      'نسخه‌های دسکتاپ پارمیس همچنین با اسکریپت استخراج فقط‌خواندنی SQL Server قابل تخلیه هستند.',
    ],
    recommendedOrder: ['products', 'customers', 'suppliers', 'invoices', 'purchase_invoices', 'chart_of_accounts'],
    columnAliasesByModule: {
      products: { name: ['نام کالا'], manual_code: ['کد کالا'], sell_price: ['قیمت فروش'] },
      customers: { full_name: ['نام مشتری', 'نام'], legacy_contact_code: ['کد تفصیلی', 'کد'], mobile_1: ['موبایل'] },
    },
    defaultDuplicateFieldsByModule: { products: ['manual_code'], customers: ['legacy_contact_code'] },
  },
  {
    id: 'general_excel',
    nameFa: 'میلیونر / اکسل و دیتابیس عمومی',
    category: 'general',
    shortDescription: 'ورود آزاد از میلیونر، نرم‌افزارهای متفرقه، اکسل، CSV، JSON، XML، SQL و SQLite',
    supportedFormats: ['XLSX', 'XLS', 'CSV', 'TSV', 'JSON', 'XML', 'SQL', 'SQLITE'],
    supportsSqlServerExtractor: true,
    defaultCurrencyConversion: 'none',
    exportStepsFa: [
      'فایل خروجی اکسل، CSV، JSON، XML، SQL یا دیتابیس SQLite خود را مستقیماً انتخاب کنید.',
      'اگر فایل چند شیت یا چند جدول دارد، در همین ویزارد جدول موردنظر را انتخاب و ستون‌ها را تطبیق دهید.',
    ],
    recommendedOrder: ['products', 'customers', 'suppliers', 'invoices', 'purchase_invoices', 'chart_of_accounts'],
    columnAliasesByModule: {},
    defaultDuplicateFieldsByModule: {},
  },
];

export const getSoftwarePresetById = (id: string | null | undefined): IranianSoftwarePreset | null =>
  IRANIAN_SOFTWARE_PRESETS.find((p) => p.id === String(id || '').trim()) || null;

export const applyCurrencyConversion = (
  rawValue: number,
  mode: CurrencyConversionMode,
): number => {
  if (!Number.isFinite(rawValue)) return 0;
  if (mode === 'irr_to_irt') return Math.round((rawValue / 10) * 100) / 100;
  if (mode === 'irt_to_irr') return Math.round(rawValue * 10 * 100) / 100;
  return rawValue;
};

/**
 * تولید اسکریپت PowerShell کاملاً فقط‌خواندنی (Read-Only) برای استخراج فایل‌های CSV با انکودینگ UTF-8
 * از SQL Server لوکال (یا بکاپ `.bak` بازیابی‌شده) برای نرم‌افزارهای محک، سپیدار، هلو، باران، دشت، قیاس و پارمیس.
 */
export const generateSqlServerExtractorScript = (softwareId: string): string => {
  const preset = getSoftwarePresetById(softwareId);
  const label = preset?.nameFa || softwareId;
  return `# =====================================================================
# اسکریپت استخراج امن و فقط‌خواندنی (Read-Only) برای مهاجرت به تازه‌سیستم
# نرم‌افزار مبدأ: ${label}
# هیچ دستور UPDATE / DELETE / ALTER / DROP در این اسکریپت وجود ندارد.
# خروجی: فایل‌های CSV استاندارد UTF-8 داخل پوشه TazeSystem_Export
# =====================================================================
param(
  [string]$ServerInstance = ".\\SQLEXPRESS",
  [string]$DatabaseName = "",
  [string]$OutputDir = ".\\TazeSystem_Export"
)

$ErrorActionPreference = "Stop"
if ([string]::IsNullOrWhiteSpace($DatabaseName)) {
  $DatabaseName = Read-Host "نام دیتابیس SQL Server را وارد کنید"
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$connStr = "Server=$ServerInstance;Database=$DatabaseName;Integrated Security=True;ApplicationIntent=ReadOnly;TrustServerCertificate=True;"
$conn = New-Object System.Data.SqlClient.SqlConnection($connStr)
$conn.Open()

try {
  Write-Host "اتصال فقط‌خواندنی برقرار شد. در حال فهرست‌برداری جداول..." -ForegroundColor Green
  $cmd = $conn.CreateCommand()
  $cmd.CommandText = "SELECT TABLE_SCHEMA, TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_SCHEMA, TABLE_NAME"
  $adapter = New-Object System.Data.SqlClient.SqlDataAdapter($cmd)
  $tablesDt = New-Object System.Data.DataTable
  [void]$adapter.Fill($tablesDt)

  $tablesDt | Export-Csv -Path (Join-Path $OutputDir "00_tables_catalog.csv") -NoTypeInformation -Encoding UTF8
  Write-Host "تعداد جداول پیداشده: $($tablesDt.Rows.Count)" -ForegroundColor Cyan

  foreach ($row in $tablesDt.Rows) {
    $schema = [string]$row.TABLE_SCHEMA
    $table = [string]$row.TABLE_NAME
    $safeName = ("\${schema}_\${table}") -replace '[^a-zA-Z0-9_]', '_'
    $outFile = Join-Path $OutputDir "$safeName.csv"
    try {
      $q = $conn.CreateCommand()
      $q.CommandTimeout = 300
      $q.CommandText = "SELECT TOP (100000) * FROM [$schema].[$table] WITH (NOLOCK)"
      $a = New-Object System.Data.SqlClient.SqlDataAdapter($q)
      $dt = New-Object System.Data.DataTable
      [void]$a.Fill($dt)
      if ($dt.Rows.Count -gt 0) {
        $dt | Export-Csv -Path $outFile -NoTypeInformation -Encoding UTF8
        Write-Host "خروجی ساخته شد: $outFile ($($dt.Rows.Count) ردیف)" -ForegroundColor Gray
      }
    } catch {
      Write-Warning "خطا در خواندن جدول $schema.$table : $($_.Exception.Message)"
    }
  }
  Write-Host "پایان! فایل‌های CSV آماده بارگذاری در «هاب مهاجرت تازه‌سیستم» هستند." -ForegroundColor Green
} finally {
  $conn.Close()
}
`;
};
