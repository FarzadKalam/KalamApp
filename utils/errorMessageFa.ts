type ErrorLike = {
  message?: string;
  code?: string;
  details?: string;
  error_description?: string;
  hint?: string;
  status?: number;
};

const contains = (value: string, pattern: RegExp | string) => {
  if (!value) return false;
  if (typeof pattern === 'string') return value.includes(pattern);
  return pattern.test(value);
};

const hasPersianText = (value: string) => /[\u0600-\u06FF]/.test(value);

export const toFaErrorMessage = (error: unknown, fallback = 'خطا در انجام عملیات'): string => {
  const errorLike = error && typeof error === 'object' ? error as ErrorLike : null;
  const raw =
    typeof error === 'string'
      ? error.trim()
      : String(errorLike?.message || errorLike?.error_description || errorLike?.details || errorLike?.hint || '').trim();
  const normalized = raw.toLowerCase();
  const code = typeof error === 'string' ? '' : String(errorLike?.code || '').trim();
  const status = typeof error === 'string' ? undefined : Number(errorLike?.status || 0) || undefined;

  if (!raw) return fallback;
  if (contains(normalized, 'chk_cash_bank_operations_linked_entity')) return 'طرف حساب یا سند مرتبط را انتخاب کنید.';
  if (contains(normalized, 'chk_cash_bank_operations_status')) return 'وضعیت عملیات نقد و بانک معتبر نیست.';
  if (contains(normalized, 'cash_bank_invalid_amount')) return 'مبلغ عملیات باید بیشتر از صفر باشد.';
  if (contains(normalized, 'cash_bank_invalid_transfer')) return 'حساب مبدأ و مقصد باید مشخص و متفاوت باشند.';
  if (contains(normalized, 'cash_bank_cheque_unavailable')) return 'چک انتخاب‌شده قابل خرج کردن نیست یا قبلاً خرج شده است.';
  if (contains(normalized, 'cash_bank_barter_changed')) return 'مانده تهاتر تغییر کرده است. اطلاعات را تازه کنید و دوباره تلاش کنید.';

  if (contains(normalized, 'commission_preview_stale') || contains(normalized, 'commission_receipts_changed')) {
    return 'اطلاعات پورسانت یا وصول چک پس از محاسبه تغییر کرده است؛ دوباره محاسبه کنید و سپس تأیید کنید.';
  }

  if (contains(normalized, 'saas_readonly_subscription_required')) {
    return 'اشتراک این سازمان پایان یافته است. اطلاعات قابل مشاهده‌اند؛ برای ثبت تغییرات، اشتراک را از صفحه حساب تمدید کنید.';
  }

  if (code === '23505' && contains(normalized, 'products_org_retail_barcode_unique')) {
    return 'این بارکد قبلاً برای کالای دیگری در همین سازمان ثبت شده است.';
  }

  if (hasPersianText(raw) && !contains(raw, '???')) return raw;

  if (
    contains(normalized, 'aborterror')
    || contains(normalized, 'signal is aborted')
    || contains(normalized, 'request was aborted')
  ) {
    return 'درخواست پیش از دریافت پاسخ متوقف شد. دوباره تلاش کنید.';
  }
  if (
    contains(normalized, 'upstream server is timing out')
    || contains(normalized, 'workerrequestcancelled')
    || contains(normalized, 'request has been cancelled by supervisor')
    || contains(normalized, 'gateway timeout')
  ) {
    return 'سرویس هوش مصنوعی در زمان مناسب پاسخ نداد. چند لحظه بعد دوباره تلاش کنید یا مدل سریع‌تری انتخاب کنید.';
  }
  if (
    contains(normalized, 'credit has been exhausted')
    || contains(normalized, "don't have enough credit")
    || contains(normalized, 'not enough credit')
    || contains(normalized, 'top up your account')
  ) {
    return 'اعتبار حساب Avalai تمام شده یا برای این درخواست کافی نیست. اعتبار پنل Avalai را شارژ کنید و دوباره تلاش کنید.';
  }
  if (status === 401 || contains(normalized, 'unauthorized') || contains(normalized, 'missing bearer token') || contains(normalized, 'invalid token')) {
    return 'نشست شما معتبر نیست. دوباره وارد حساب کاربری شوید.';
  }
  if (status === 403 || contains(normalized, 'forbidden') || contains(normalized, 'not authorized') || contains(normalized, 'access denied')) {
    return 'شما دسترسی لازم برای انجام این عملیات را ندارید.';
  }
  if (status === 404 || contains(normalized, 'not found') || contains(normalized, 'was not found')) {
    return 'مورد درخواستی پیدا نشد.';
  }
  if (status === 405 || contains(normalized, 'method not allowed')) {
    return 'روش ارسال درخواست معتبر نیست.';
  }
  if (status === 408 || contains(normalized, 'timeout') || contains(normalized, 'statement timeout')) {
    return 'زمان پاسخ‌گویی سرور تمام شد. دوباره تلاش کنید.';
  }
  if (status === 429 || contains(normalized, 'rate limit') || contains(normalized, 'too many requests')) {
    return 'تعداد درخواست‌ها زیاد است. کمی صبر کنید و دوباره تلاش کنید.';
  }
  if (status && status >= 500) {
    return 'خطای داخلی سرور رخ داد. چند لحظه بعد دوباره تلاش کنید.';
  }

  if (contains(normalized, 'tuple to be updated was already modified by an operation triggered by the current command')) {
    return 'تغییرات به دلیل خطای همگام‌سازی داخلی رکورد ذخیره نشد. لطفاً موضوع را به پشتیبانی اطلاع دهید.';
  }

  if (contains(normalized, 'commission_calculation_delete_not_allowed')) {
    return 'شما دسترسی حذف محاسبه پورسانت را ندارید.';
  }
  if (contains(normalized, 'commission_calculation_not_found')) {
    return 'محاسبه پورسانت موردنظر پیدا نشد یا قبلاً حذف شده است.';
  }
  if (contains(normalized, 'commission_calculation_cannot_be_deleted')) {
    return 'این محاسبه پورسانت قبلاً وارد فیش شده یا دیگر قابل حذف نیست.';
  }

  if (contains(normalized, 'process template not found')) {
    return 'الگوی فرآیند برای این سازمان پیدا نشد.';
  }
  if (contains(normalized, 'posted journal entry must have non-zero debit and credit totals')) {
    return 'برای ثبت نهایی، سند باید حداقل یک ردیف بدهکار و یک ردیف بستانکار با مبلغ غیرصفر داشته باشد.';
  }
  if (contains(normalized, 'journal entry is not balanced')) {
    return 'سند تراز نیست. جمع بدهکار و بستانکار باید برابر باشد.';
  }
  if (contains(normalized, 'fiscal year not found for journal entry')) {
    return 'سال مالی سند پیدا نشد.';
  }
  if (contains(normalized, 'entry date') && contains(normalized, 'is outside fiscal year range')) {
    return 'تاریخ سند خارج از بازه سال مالی انتخابی است.';
  }
  if (contains(normalized, 'cannot post journal entry in a closed fiscal year')) {
    return 'ثبت نهایی در سال مالی بسته مجاز نیست.';
  }
  if (contains(normalized, 'posted journal entry must have a fiscal year')) {
    return 'برای ثبت نهایی، انتخاب سال مالی الزامی است.';
  }
  if (contains(normalized, 'cannot change posted journal entry back to draft')) {
    return 'سند ثبت‌نهایی‌شده قابل برگشت به پیش‌نویس نیست.';
  }
  if (contains(normalized, 'posted journal entry is locked and cannot be edited directly')) {
    return 'سند ثبت‌نهایی‌شده قفل است و قابل ویرایش مستقیم نیست.';
  }
  if (contains(normalized, 'only draft journal entries can be deleted')) {
    return 'فقط اسناد پیش‌نویس قابل حذف هستند.';
  }
  if (contains(normalized, 'journal line must reference a journal entry')) {
    return 'هر ردیف سند باید به یک سند حسابداری معتبر متصل باشد.';
  }
  if (contains(normalized, 'parent journal entry not found for journal line mutation')) {
    return 'سند والد برای تغییر ردیف پیدا نشد.';
  }
  if (contains(normalized, 'only draft journal entries can be modified')) {
    return 'فقط ردیف‌های اسناد پیش‌نویس قابل تغییر هستند.';
  }
  if (contains(normalized, 'target journal entry not found for journal line move')) {
    return 'سند مقصد برای انتقال ردیف پیدا نشد.';
  }
  if (contains(normalized, 'cannot move line to a non-draft journal entry')) {
    return 'انتقال ردیف به سند غیرپیش‌نویس مجاز نیست.';
  }
  if (contains(normalized, 'web_form_slug_required')) {
    return 'شناسه لینک وب‌فرم الزامی است.';
  }
  if (contains(normalized, 'web_form_not_found')) {
    return 'وب‌فرم موردنظر پیدا نشد.';
  }
  if (contains(normalized, 'web_form_auth_required')) {
    return 'برای ارسال این فرم باید وارد حساب کاربری شوید.';
  }
  if (contains(normalized, 'web_form_target_required')) {
    return 'بخش مقصد وب‌فرم مشخص نشده است.';
  }
  if (contains(normalized, 'web_form_target_not_allowed') || contains(normalized, 'web_form_target_invalid')) {
    return 'بخش مقصد این وب‌فرم معتبر نیست.';
  }
  if (contains(normalized, 'recycle bin source table') && contains(normalized, 'not valid')) {
    return 'منبع رکورد در سطل بازیافت معتبر نیست.';
  }
  if (contains(normalized, 'restore window') && contains(normalized, 'has expired')) {
    return 'مهلت بازگردانی این رکورد تمام شده است.';
  }
  if (contains(normalized, 'no matching columns were found')) {
    return 'ستون‌های لازم برای بازگردانی رکورد پیدا نشد.';
  }
  if (contains(normalized, 'parent_id cannot reference itself')) {
    return 'جایگاه سازمانی نمی‌تواند زیرمجموعه خودش باشد.';
  }
  if (contains(normalized, 'tree cycle detected')) {
    return 'ساختار جایگاه‌های سازمانی چرخه دارد و معتبر نیست.';
  }
  if (contains(normalized, 'org_id is required')) {
    return 'شناسه سازمان الزامی است.';
  }
  if (contains(normalized, 'fiscal_id is required')) {
    return 'شناسه مالیاتی الزامی است.';
  }
  if (contains(normalized, 'taxpayer-system connection is not active')) {
    return 'اتصال سامانه مودیان فعال نیست.';
  }
  if (contains(normalized, 'seller economic code is missing')) {
    return 'کد اقتصادی فروشنده در تنظیمات شرکت ثبت نشده است.';
  }
  if (contains(normalized, 'private key has not been saved')) {
    return 'کلید خصوصی سامانه مودیان ذخیره نشده است.';
  }
  if (contains(normalized, 'stored private key format is invalid')) {
    return 'فرمت کلید خصوصی ذخیره‌شده معتبر نیست.';
  }
  if (contains(normalized, 'the private key must be pkcs#8')) {
    return 'فرمت کلید خصوصی باید PKCS#8 باشد.';
  }
  if (contains(normalized, 'certificate is required for taxpayer-system v2 mode')) {
    return 'برای مسیر نسخه ۲ سامانه مودیان، گواهی امضا الزامی است.';
  }
  if (contains(normalized, 'server public key is missing')) {
    return 'کلید عمومی سرور سامانه مودیان دریافت نشد.';
  }
  if (contains(normalized, 'nonce response did not include nonce') || contains(normalized, 'nonce response')) {
    return 'پاسخ nonce سامانه مودیان معتبر نبود.';
  }
  if (contains(normalized, 'get_token succeeded but no access token was returned') || contains(normalized, 'no access token was returned')) {
    return 'توکن دسترسی سامانه مودیان دریافت نشد.';
  }
  if (contains(normalized, 'sales invoice was not found')) {
    return 'فاکتور فروش پیدا نشد.';
  }
  if (contains(normalized, 'invoice has no rows to send') || contains(normalized, 'invoice has no rows') || contains(normalized, 'rows to send')) {
    return 'فاکتور هیچ ردیفی برای ارسال به سامانه مودیان ندارد.';
  }
  if (contains(normalized, 'customer identity data is incomplete')) {
    return 'اطلاعات هویتی مشتری کامل نیست.';
  }
  if (contains(normalized, 'fiscal memory id must be exactly 6 characters')) {
    return 'شناسه یکتای حافظه مالیاتی باید دقیقا ۶ کاراکتر باشد.';
  }
  if (contains(normalized, 'product/service identifier is missing')) {
    return 'شناسه کالا/خدمت برای یکی از ردیف‌های فاکتور ثبت نشده است.';
  }
  if (contains(normalized, 'taxpayer measure unit code is missing')) {
    return 'کد واحد اندازه‌گیری مودیان برای یکی از ردیف‌های فاکتور ثبت نشده است.';
  }
  if (contains(normalized, 'quantity is invalid')) {
    return 'تعداد یکی از ردیف‌های فاکتور معتبر نیست.';
  }
  if (contains(normalized, 'settlement method is required for taxpayer-system invoices')) {
    return 'برای ارسال فاکتور به سامانه مودیان، انتخاب روش تسویه الزامی است.';
  }
  if (contains(normalized, 'only irr and irt are supported for taxpayer-system invoices')) {
    return 'برای فاکتورهای سامانه مودیان فقط واحد پولی ریال یا تومان پشتیبانی می‌شود.';
  }
  if (contains(normalized, 'legacy serial must be decimal')) {
    return 'سریال قبلی باید به‌صورت عدد ده‌دهی، بخش هگز ۱۰ کاراکتری سریال، یا شناسه مالیاتی کامل ۲۲ کاراکتری وارد شود.';
  }
  if (contains(normalized, 'invoice_id is required')) {
    return 'شناسه فاکتور الزامی است.';
  }
  if (contains(normalized, 'unsupported action')) {
    return 'عملیات درخواستی پشتیبانی نمی‌شود.';
  }
  if (contains(normalized, 'submission uid is missing') || contains(normalized, 'submission uid/reference number/taxid is missing')) {
    return 'شناسه ارسال سامانه مودیان پیدا نشد.';
  }

  if (code === '23505' || contains(normalized, 'duplicate key value')) {
    return 'رکورد تکراری است و قبلا ثبت شده.';
  }
  if (code === '23503' || contains(normalized, 'violates foreign key constraint')) {
    return 'به دلیل وابستگی داده‌ها، این عملیات قابل انجام نیست.';
  }
  if (code === '23502' || contains(normalized, 'null value in column')) {
    return 'یکی از فیلدهای الزامی تکمیل نشده است.';
  }
  if (code === '22P02' || contains(normalized, 'invalid input syntax')) {
    return 'مقدار واردشده معتبر نیست.';
  }
  if (code === '22003' || contains(normalized, 'out of range for type integer')) {
    return 'نوع یکی از ستون‌های دیتابیس برای این مقدار مناسب نیست. شماره تماس‌ها و کدهای شناسه باید به صورت متن ذخیره شوند.';
  }
  if (code === '42501' || contains(normalized, 'permission denied') || contains(normalized, 'row-level security')) {
    return 'شما دسترسی لازم برای انجام این عملیات را ندارید.';
  }

  if (contains(normalized, 'failed to fetch') || contains(normalized, 'networkerror') || contains(normalized, 'cors') || contains(normalized, 'network request failed')) {
    return 'ارتباط با سرور برقرار نشد. اتصال شبکه یا تنظیمات سرور را بررسی کنید.';
  }
  if (contains(normalized, 'edge function returned a non-2xx status code') || contains(normalized, 'functionshttperror')) {
    return 'اجرای سرویس سمت سرور ناموفق بود. تنظیمات اتصال و متن خطای سرویس را بررسی کنید.';
  }
  if (contains(normalized, 'edge function returned a non-2xx status')) {
    return 'اجرای سرویس سمت سرور ناموفق بود.';
  }
  if (contains(normalized, 'missing supabase environment variables') || contains(normalized, 'supabase function secrets are not configured')) {
    return 'تنظیمات سرور کامل نیست. متغیرهای محیطی Supabase را بررسی کنید.';
  }
  if (contains(normalized, 'could not upload media file to storage')) {
    return 'آپلود فایل در فضای ذخیره‌سازی ناموفق بود.';
  }
  if (contains(normalized, 'could not load sms settings')) {
    return 'خواندن تنظیمات پیامک ناموفق بود.';
  }
  if (contains(normalized, 'could not insert inbound sms')) {
    return 'ثبت پیامک ورودی ناموفق بود.';
  }
  if (contains(normalized, 'could not load voip settings')) {
    return 'خواندن تنظیمات VoIP ناموفق بود.';
  }
  if (contains(normalized, 'could not query call log')) {
    return 'خواندن گزارش تماس ناموفق بود.';
  }
  if (contains(normalized, 'could not save call log')) {
    return 'ذخیره گزارش تماس ناموفق بود.';
  }
  if (contains(normalized, 'phone duplicate lookup failed')) {
    return 'بررسی تکراری بودن شماره موبایل ناموفق بود.';
  }
  if (contains(normalized, 'email duplicate lookup failed')) {
    return 'بررسی تکراری بودن ایمیل ناموفق بود.';
  }
  if (contains(normalized, 'bot send failed')) {
    return 'ارسال پیام بات ناموفق بود.';
  }
  if (contains(normalized, 'rubika') && contains(normalized, 'failed')) {
    return 'ارتباط با روبیکا ناموفق بود.';
  }
  if (contains(normalized, 'telefonchy') && contains(normalized, 'http')) {
    return 'ارتباط با سرویس تلفنچی ناموفق بود.';
  }
  if (contains(normalized, 'invalid login credentials')) {
    return 'ایمیل یا رمز عبور درست نیست.';
  }
  if (
    contains(normalized, 'already registered')
    || contains(normalized, 'email address already')
    || contains(normalized, 'email has already been taken')
    || contains(normalized, 'user already registered')
  ) {
    return 'این ایمیل قبلاً استفاده شده است.';
  }
  if (contains(normalized, 'email not confirmed')) {
    return 'ایمیل هنوز تایید نشده است.';
  }

  return fallback;
};
