import { uuid } from './calendar-activity-plan.ts';

const enabled = (value:unknown)=>['true','1','yes','active'].includes(String(value).toLowerCase());
const number = (v:unknown)=>{
  if(typeof v==='number') return v;
  if(typeof v!=='string'||!v.trim()) return NaN;
  return Number(v.replace(/[,٬]/g,'').replace(/٫/g,'.').replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)&15)));
};

export function costPricePlan(input:any,list:any,product:any) {
  if(!uuid(input?.product_id)||!uuid(input?.list_id)||input.product_id!==product?.id||input.list_id!==list?.id ||
      !Array.isArray(list.items) || !list.updated_at || !product.updated_at) throw new Error('کالا و فهرست قیمت معتبر و قابل مشاهده لازم است.');
  const matches=list.items.map((item:any,index:number)=>({item,index})).filter(({item}:any)=>item?.product_id===product.id);
  if(matches.length!==1) throw new Error('ردیف کالا در فهرست پیدا نشد یا تکراری است. ردیف را مشخص کنید.');
  const {item,index}=matches[0];
  const oldCost=number(item.buy_price), oldSale=number(item.price), buy=number(input.buy_price);
  const oldProfit=number(item.profit_percentage);
  const profit=Number.isFinite(oldProfit)?oldProfit:oldCost>0?(oldSale/oldCost-1)*100:NaN;
  if(!Number.isFinite(profit)||profit<=-100||!Number.isFinite(oldSale)||oldSale<0||!Number.isFinite(oldCost)||oldCost<0||
    !Number.isSafeInteger(buy)||buy<=0) throw new Error('برای حفظ سود، قیمت خرید جدید و اطلاعات معتبر ردیف قبلی را مشخص کنید.');
  const price=Math.round(buy*(1+profit/100));
  if(!Number.isSafeInteger(price)||price<=0) throw new Error('قیمت فروش محاسبه‌شده معتبر نیست.');
  const flag=input.is_default_sell_price;
  if(flag!==undefined && typeof flag!=='boolean') throw new Error('وضعیت پیش‌فرض باید روشن یا خاموش باشد.');
  const previous=enabled(item.is_default_sell_price);
  const next=flag??previous;
  const sync=next && enabled(list.status);
  const plan={list_id:list.id,product_id:product.id,index,list_version:list.updated_at,product_version:product.updated_at,
    price,buy_price:buy,profit_percentage:profit,is_default_sell_price:next,sync};
  const fa=(v:number)=>v.toLocaleString('fa-IR',{maximumFractionDigits:6});
  const label=(v:boolean)=>v?'بله':'خیر';
  const summary=[list.name,product.name,'خرید از '+fa(oldCost)+' به '+fa(buy),'سود روی خرید '+fa(profit)+'٪',
    'فروش از '+fa(oldSale)+' به '+fa(price),'پیش‌فرض از '+label(previous)+' به '+label(next),
    sync?'قیمت خرید و فروش خود کالا هم تغییر می‌کند':'قیمت پایهٔ کالا تغییر نمی‌کند'].join(' · ');
  return {plan,summary};
}
