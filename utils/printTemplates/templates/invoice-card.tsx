import React from 'react';
import { resolveManagerTitle } from '../../companySettings';
import { buildInvoiceAdjustmentDisplay, resolveInvoiceRowBaseAmount } from '../../invoicePresentation';

interface InvoiceCardProps {
  data: any;
  formatPersianPrice: (price: number) => string;
  toPersianNumber: (str: string) => string;
  safeJalaliFormat: (date: any, format: string) => string;
  relationOptions?: Record<string, any[]>;
  templateId?: string; // invoice_sales_official | invoice_sales_simple
  customer?: any;
  seller?: any;
}

export const InvoiceCard: React.FC<InvoiceCardProps> = ({
  data,
  formatPersianPrice,
  toPersianNumber,
  safeJalaliFormat,
  relationOptions = {},
  templateId = 'invoice_sales_official',
  customer,
  seller,
}) => {
  if (!data) return null;

  const isMobilePrint = typeof window !== 'undefined' && window.innerWidth < 768;
  const getRelationLabel = (fieldKey: string, value: any) => {
    if (!value) return '';
    const options = relationOptions[fieldKey] || [];
    const match = options.find((opt: any) => opt.value === value);
    return match?.name || match?.label || '';
  };
  const getAnyRelationLabel = (value: any) => {
    if (!value) return '';
    for (const options of Object.values(relationOptions || {})) {
      const match = Array.isArray(options) ? options.find((opt: any) => opt.value === value) : null;
      const label = match?.name || match?.label || '';
      if (label) return label;
    }
    return '';
  };
  const getBillboardRelationLabel = (value: any) => {
    if (!value) return '';
    for (const options of Object.values(relationOptions || {})) {
      const match = Array.isArray(options)
        ? options.find((opt: any) =>
            String(opt?.value || '').trim() === String(value || '').trim() &&
            (String(opt?.module || '').trim() === 'billboards' || String(opt?.tagLabel || '').trim() === 'محیطی')
          )
        : null;
      const label = match?.label || match?.name || '';
      if (label) return label;
    }
    return '';
  };
  const customerLabel = getRelationLabel('customer_id', data.customer_id) || data.customer_name || data.customer_id || '-';
  
  const buyer = customer || data.customer || {};
  const buyerFullName = buyer.full_name || `${buyer.first_name || ''} ${buyer.last_name || ''}`.trim() || customerLabel;
  const buyerBusiness = buyer.business_name || buyer.company || buyer.organization;
  const buyerPhone = buyer.mobile_1 || buyer.phone || buyer.mobile || data.customer_phone;
  const buyerAddress = buyer.address || data.customer_address;
  const buyerCity = buyer.city;
  const buyerProvince = buyer.province;

  const sellerInfo = seller || data.company_settings || {};
  const sellerName =
    sellerInfo.company_full_name ||
    sellerInfo.trade_name ||
    sellerInfo.company_name ||
    sellerInfo.name ||
    'فروشنده';
  const sellerLogoUrl = String(
    sellerInfo.logo_url || sellerInfo.logo || sellerInfo.icon_url || sellerInfo.image_url || ''
  ).trim();
  const sellerMobile = sellerInfo.mobile;
  const sellerPhone = sellerInfo.phone;
  const sellerAddress = sellerInfo.address;
  const sellerNationalId = sellerInfo.national_id;
  const sellerWebsite = sellerInfo.website;
  const sellerEmail = sellerInfo.email;
  const sellerCeoName = sellerInfo.ceo_name;
  const sellerManagerTitle = resolveManagerTitle(sellerInfo);
  const sellerContactSummary = [sellerMobile, sellerPhone].filter(Boolean).join(' - ');
  const currencyLabel = String(data?.company_settings?.currency_label || sellerInfo?.currency_label || 'ریال').trim() || 'ریال';
  const invoiceDescription = String(data?.description ?? '').trim();

  const getInvoiceItemProductLabel = (item: any) => {
    if (!item) return '-';
    return (
      item.package_name
      || item.package?.name
      || getRelationLabel('invoiceItems_package_id', item.package_id)
      || getRelationLabel('package_id', item.package_id)
      || getAnyRelationLabel(item.package_id)
      || item.package_id
      ||
      item.billboard?.address
      || item.billboard_address
      || item.selected_billboard_address
      || item.address
      || getBillboardRelationLabel(item.product_id)
      ||
      item.selected_billboard_name
      || item.billboard_name
      || item.billboard_title
      || item.selected_product_name
      || item.product_name
      || item.product?.name
      || getRelationLabel('invoiceItems_product_id', item.product_id)
      || getRelationLabel('product_id', item.product_id)
      || getAnyRelationLabel(item.product_id)
      || item.product_id
      || '-'
    );
  };

  const invoiceItems = Array.isArray(data?.invoiceItems) ? data.invoiceItems : [];
  const itemsSubtotal = invoiceItems.reduce((sum: number, item: any) => {
    const rowTotal = Number(item?.total_price || 0);
    if (Number.isFinite(rowTotal) && rowTotal > 0) return sum + rowTotal;
    return sum + (Number(item?.quantity || 0) * Number(item?.unit_price || 0));
  }, 0);
  const globalDiscountType = String(data?.global_discount_type || '').trim().toLowerCase() === 'percent' ? 'percent' : 'amount';
  const globalDiscountValue = Math.max(0, Number(data?.global_discount_value || 0));
  const financials = data?.taxpayer_financial_snapshot ?? data?.club_discount_snapshot;
  const clubGlobal = Number(financials?.clubGlobal || 0);
  const globalDiscountAmount = financials?.manualGlobal ?? Math.min(
    Math.max(itemsSubtotal, 0),
    globalDiscountType === 'percent'
      ? (Math.max(itemsSubtotal, 0) * Math.min(globalDiscountValue, 100)) / 100
      : globalDiscountValue
  );

  return (
    <div 
      className="print-card invoice-print-card" 
      style={{ 
        width: '148mm', 
        // Item rows may become taller after their actual font loads. Let the
        // card grow instead of hiding the final row beneath a fixed page area.
        minHeight: '210mm',
        height: 'auto',
        padding: isMobilePrint ? '8px' : '12px',
        display: 'flex',
        flexDirection: 'column',
        fontSize: isMobilePrint ? '7px' : '8px'
      }}
    >
      {/* هدر */}
      <div 
        style={{ 
          textAlign: 'right', 
          paddingBottom: isMobilePrint ? '8px' : '12px', 
          borderBottom: '2px solid rgb(var(--brand-500-rgb))', 
          marginBottom: isMobilePrint ? '8px' : '12px',
          lineHeight: '1.3'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: isMobilePrint ? '6px' : '10px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontSize: isMobilePrint ? '13px' : '16px',
              fontWeight: 'bold',
              color: 'rgb(var(--brand-500-rgb))',
              marginBottom: '2px'
            }}>
              فاکتور فروش
            </div>
            <div style={{
              fontSize: isMobilePrint ? '8px' : '10px',
              color: '#666'
            }}>
              {data.system_code || data.name || '-'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: isMobilePrint ? '4px' : '6px', minWidth: 0 }}>
            <div style={{
              fontSize: isMobilePrint ? '7px' : '8px',
              fontWeight: 700,
              color: '#374151',
              overflowWrap: 'anywhere',
              textAlign: 'left',
            }}>
              {sellerName}
            </div>
            {sellerLogoUrl ? (
              <img
                src={sellerLogoUrl}
                alt="لوگوی فروشنده"
                style={{
                  display: 'block',
                  width: isMobilePrint ? '28px' : '36px',
                  height: isMobilePrint ? '28px' : '36px',
                  objectFit: 'contain',
                  flex: '0 0 auto',
                }}
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* اطلاعات مشتری/فروشنده و فاکتور - 2 ستون */}
      <div 
        style={{ 
          display: 'grid', 
          gridTemplateColumns: '1fr 1fr', 
          gap: isMobilePrint ? '6px' : '12px', 
          margin: isMobilePrint ? '8px 0' : '12px 0',
          fontSize: isMobilePrint ? '7px' : '8px',
          lineHeight: '1.4'
        }}
      >
        {/* سمت راست: اطلاعات مشتری */}
        <div style={{ textAlign: 'right' }}>
          <div style={{ 
            fontWeight: 'bold', 
            color: '#333', 
            marginBottom: isMobilePrint ? '2px' : '3px',
            fontSize: isMobilePrint ? '7px' : '8px'
          }}>
            مشتری
          </div>
          <table style={{ 
            width: '100%', 
            fontSize: isMobilePrint ? '6.5px' : '7.5px',
            borderCollapse: 'collapse'
          }}>
            <tbody>
              <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                <td style={{ fontWeight: 'bold', width: '30%', padding: isMobilePrint ? '1px' : '2px' }}>نام:</td>
                <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                  {buyerFullName || customerLabel}
                </td>
              </tr>
              {(buyerBusiness || buyerPhone) && (
                <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                  <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>کسب‌وکار:</td>
                  <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                    {buyerBusiness || '-'}
                  </td>
                </tr>
              )}
              {(buyerPhone || buyerAddress) && (
                <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                  <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>تماس:</td>
                  <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                    {buyerPhone || '-'}
                  </td>
                </tr>
              )}
              {(buyerAddress || buyerCity || buyerProvince) && templateId === 'invoice_sales_official' && (
                <tr>
                  <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>آدرس:</td>
                  <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                    {[buyerProvince, buyerCity, buyerAddress].filter(Boolean).join('، ') || '-'}
                  </td>
                </tr>
              )}
              <tr>
                <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>تاریخ:</td>
                <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                  {data.invoice_date ? toPersianNumber(safeJalaliFormat(data.invoice_date, 'YYYY/MM/DD')) : '-'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* سمت چپ: اطلاعات فاکتور / فروشنده */}
        <div style={{ textAlign: 'right' }}>
          <div style={{ 
            fontWeight: 'bold', 
            color: '#333', 
            marginBottom: isMobilePrint ? '2px' : '3px',
            fontSize: isMobilePrint ? '7px' : '8px'
          }}>
            {templateId === 'invoice_sales_official' ? 'فروشنده' : 'اطلاعات'}
          </div>
          <table style={{ 
            width: '100%', 
            fontSize: isMobilePrint ? '6.5px' : '7.5px',
            borderCollapse: 'collapse'
          }}>
            <tbody>
              <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                <td style={{ fontWeight: 'bold', width: '30%', padding: isMobilePrint ? '1px' : '2px' }}>شماره:</td>
                <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                  {data.name || '-'}
                </td>
              </tr>
              <tr>
                <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>وضعیت:</td>
                <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                  {data.status || '-'}
                </td>
              </tr>
              {templateId === 'invoice_sales_official' && (
                <>
                  <tr style={{ borderTop: '1px solid #f0f0f0' }}>
                    <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>نام فروشنده:</td>
                    <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                      {sellerName}
                    </td>
                  </tr>
                  {sellerCeoName && (
                    <tr>
                      <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>{sellerManagerTitle}:</td>
                      <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                        {sellerCeoName}
                      </td>
                    </tr>
                  )}
                  {sellerNationalId && (
                    <tr>
                      <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>شناسه/کد اقتصادی:</td>
                      <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                        {sellerNationalId}
                      </td>
                    </tr>
                  )}
                  {sellerMobile && (
                    <tr>
                      <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>همراه:</td>
                      <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                        {sellerMobile}
                      </td>
                    </tr>
                  )}
                  {sellerPhone && (
                    <tr>
                      <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>تلفن:</td>
                      <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                        {sellerPhone}
                      </td>
                    </tr>
                  )}
                  {sellerEmail && (
                    <tr>
                      <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>ایمیل:</td>
                      <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                        {sellerEmail}
                      </td>
                    </tr>
                  )}
                  {sellerAddress && (
                    <tr>
                      <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>آدرس:</td>
                      <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                        {sellerAddress}
                      </td>
                    </tr>
                  )}
                  {sellerWebsite && (
                    <tr>
                      <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>وب‌سایت:</td>
                      <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                        {sellerWebsite}
                      </td>
                    </tr>
                  )}
                </>
              )}
              {templateId === 'invoice_sales_simple' && (
                <tr>
                  <td style={{ fontWeight: 'bold', padding: isMobilePrint ? '1px' : '2px' }}>فروشنده:</td>
                  <td style={{ paddingRight: isMobilePrint ? '2px' : '4px', padding: isMobilePrint ? '1px' : '2px' }}>
                    {[sellerName, sellerContactSummary || sellerPhone].filter(Boolean).join(' - ') || sellerName}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* جدول اقلام */}
      <div style={{ 
        margin: isMobilePrint ? '6px 0' : '10px 0', 
        flex: '0 0 auto',
        minHeight: 0,
        overflow: 'visible'
      }}>
        <table style={{ 
          width: '100%', 
          borderCollapse: 'collapse', 
          fontSize: isMobilePrint ? '6px' : '7.5px',
          border: '1px solid #ddd'
        }}>
          <thead>
            <tr style={{ background: '#f5f5f5', borderBottom: '1px solid rgb(var(--brand-500-rgb))' }}>
              <th style={{ 
                padding: isMobilePrint ? '2px' : '4px', 
                textAlign: 'right', 
                fontWeight: 'bold', 
                width: '45%',
                borderRight: '1px solid #ddd',
                fontSize: isMobilePrint ? '6px' : '7px'
              }}>محصول</th>
              <th style={{ 
                padding: isMobilePrint ? '2px' : '4px', 
                textAlign: 'center', 
                fontWeight: 'bold', 
                width: '15%',
                borderRight: '1px solid #ddd',
                fontSize: isMobilePrint ? '6px' : '7px'
              }}>تعداد</th>
              <th style={{ 
                padding: isMobilePrint ? '2px' : '4px', 
                textAlign: 'center', 
                fontWeight: 'bold', 
                width: '20%',
                borderRight: '1px solid #ddd',
                fontSize: isMobilePrint ? '6px' : '7px'
              }}>قیمت</th>
              <th style={{ 
                padding: isMobilePrint ? '2px' : '4px', 
                textAlign: 'center', 
                fontWeight: 'bold', 
                width: '20%',
                fontSize: isMobilePrint ? '6px' : '7px'
              }}>جمع</th>
            </tr>
          </thead>
          <tbody>
            {data.invoiceItems && Array.isArray(data.invoiceItems) && data.invoiceItems.length > 0 ? (
              data.invoiceItems.map((item: any, idx: number) => {
                const productLabel = getInvoiceItemProductLabel(item);
                const deliveryTime = String(item?.delivery_time || '').trim();
                const discountDisplay = buildInvoiceAdjustmentDisplay({
                  value: item?.discount,
                  type: item?.discount_type,
                  baseAmount: resolveInvoiceRowBaseAmount(item),
                  currencyLabel,
                });
                const clubRow = financials?.rows?.[idx];
                const rowTotal = clubRow?.total ?? (Number(item?.total_price || 0) > 0
                  ? Number(item.total_price)
                  : (Number(item.quantity || 0) * Number(item.unit_price || 0)));
                return (
                  <tr key={idx} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ 
                    padding: isMobilePrint ? '1px 2px' : '3px 4px', 
                    textAlign: 'right', 
                    borderRight: '1px solid #eee',
                    wordBreak: 'break-word',
                    fontSize: isMobilePrint ? '6px' : '7px'
                  }}>
                    <div>{productLabel}</div>
                    {deliveryTime ? (
                      <div style={{ marginTop: '2px', color: '#6b7280', fontSize: isMobilePrint ? '5.5px' : '6px', lineHeight: 1.6 }}>
                        زمان تحویل: {deliveryTime}
                      </div>
                    ) : null}
                    {discountDisplay.hasValue ? (
                      <div style={{ marginTop: '2px', color: '#b45309', fontSize: isMobilePrint ? '5.5px' : '6px', lineHeight: 1.6 }}>
                        تخفیف: {discountDisplay.primaryText}
                        {discountDisplay.secondaryText ? ` (${discountDisplay.secondaryText})` : ''}
                      </div>
                    ) : null}
                    {clubRow?.club > 0 && (
                      <div style={{ marginTop: '2px', color: '#475569', fontSize: '6px' }}>
                        پاداش باشگاه مشتریان · {formatPersianPrice(clubRow.club)}
                      </div>
                    )}
                  </td>
                  <td style={{ 
                    padding: isMobilePrint ? '1px 2px' : '3px 4px', 
                    textAlign: 'center', 
                    borderRight: '1px solid #eee',
                    fontSize: isMobilePrint ? '6px' : '7px'
                  }}>
                    {toPersianNumber(String(item.quantity || 0))}
                  </td>
                  <td style={{ 
                    padding: isMobilePrint ? '1px 2px' : '3px 4px', 
                    textAlign: 'center', 
                    borderRight: '1px solid #eee',
                    fontSize: isMobilePrint ? '6px' : '7px'
                  }}>
                    {formatPersianPrice(item.unit_price || 0)}
                  </td>
                  <td style={{ 
                    padding: isMobilePrint ? '1px 2px' : '3px 4px', 
                    textAlign: 'center', 
                    fontWeight: 'bold',
                    fontSize: isMobilePrint ? '6px' : '7px'
                  }}>
                    {formatPersianPrice(rowTotal)}
                  </td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={4} style={{ 
                  padding: isMobilePrint ? '4px' : '8px', 
                  textAlign: 'center', 
                  color: '#999',
                  fontSize: isMobilePrint ? '6px' : '7px'
                }}>
                  موردی وجود ندارد
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* خلاصه مالی */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: '1fr 1fr', 
        gap: isMobilePrint ? '6px' : '8px', 
        margin: isMobilePrint ? '6px 0' : '8px 0',
        padding: isMobilePrint ? '6px' : '8px',
        background: '#f9f9f9',
        borderRadius: '4px',
        fontSize: isMobilePrint ? '6.5px' : '7.5px'
      }}>
        {/* سمت راست: محاسبات */}
        <div style={{ textAlign: 'right', lineHeight: '1.4' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: isMobilePrint ? '2px' : '3px', gap: '2px' }}>
            <span>جمع:</span>
            <span style={{ fontWeight: 'bold', fontSize: isMobilePrint ? '6px' : '7px' }}>
              {formatPersianPrice(data.total_invoice_amount || 0)}
            </span>
          </div>
          {globalDiscountAmount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: isMobilePrint ? '2px' : '3px', color: '#d97706', gap: '2px' }}>
              <span>تخفیف:</span>
              <span style={{ fontSize: isMobilePrint ? '6px' : '7px' }}>
                {globalDiscountType === 'percent'
                  ? `${toPersianNumber(String(globalDiscountValue))} درصد (${formatPersianPrice(globalDiscountAmount)} ${currencyLabel})`
                  : formatPersianPrice(globalDiscountAmount)}
              </span>
            </div>
          )}
          {clubGlobal > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '2px' }}>
              <span>پاداش کل باشگاه مشتریان</span>
              <span>{formatPersianPrice(clubGlobal)}</span>
            </div>
          )}
          {Number(financials?.vat ?? data.total_tax ?? 0) > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669', gap: '2px' }}>
              <span>مالیات:</span>
              <span style={{ fontSize: isMobilePrint ? '6px' : '7px' }}>
                {formatPersianPrice(financials?.vat ?? data.total_tax)}
              </span>
            </div>
          )}
        </div>

        {/* سمت چپ: جمع کل */}
        <div style={{ 
          display: 'flex', 
          flexDirection: 'column', 
          justifyContent: 'center',
          textAlign: 'center',
          padding: isMobilePrint ? '4px' : '6px',
          background: 'rgb(var(--brand-500-rgb))',
          borderRadius: '3px',
          color: 'white'
        }}>
          <div style={{ 
            fontSize: isMobilePrint ? '6px' : '7px', 
            opacity: 0.9, 
            marginBottom: isMobilePrint ? '1px' : '2px'
          }}>
            جمع کل
          </div>
          <div style={{ 
            fontSize: isMobilePrint ? '9px' : '11px', 
            fontWeight: 'bold', 
            fontFamily: 'monospace'
          }}>
            {formatPersianPrice(data.total_invoice_amount || 0)}
          </div>
        </div>
      </div>

      {invoiceDescription ? (
        <div
          style={{
            margin: isMobilePrint ? '6px 0' : '8px 0',
            padding: isMobilePrint ? '5px 6px' : '7px 8px',
            border: '1px solid #ddd',
            borderRadius: '4px',
            background: '#fff',
            textAlign: 'right',
            fontSize: isMobilePrint ? '6.5px' : '7.5px',
            lineHeight: 1.8,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
          }}
        >
          <div style={{ marginBottom: isMobilePrint ? '2px' : '3px', fontWeight: 'bold', color: '#374151' }}>
            توضیحات فاکتور
          </div>
          <div>{invoiceDescription}</div>
        </div>
      ) : null}

      {/* فوتر */}
      <div style={{ 
        marginTop: 'auto',
        paddingTop: isMobilePrint ? '4px' : '8px', 
        borderTop: '1px solid #ddd',
        textAlign: 'center',
        fontSize: isMobilePrint ? '6px' : '7px',
        color: '#999',
        lineHeight: '1.2'
      }}>
        {sellerName}
      </div>
    </div>
  );
};
