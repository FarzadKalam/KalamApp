import {describe,it,expect} from 'vitest';
import {buildInstagramContactDraft,extractInstagramContactPhones} from './instagramContactDraft';
const inbound=(content_text:string)=>({direction:'inbound',content_text});
describe('Instagram contact drafts',()=>{
 it('normalizes Persian and Arabic digits and international Iranian formats through the shared phone rules',()=>{
  const phones=extractInstagramContactPhones([inbound('تماس: +۹۸ (۹۱۲) ٣٤٥-٦٧٨٩'),inbound('09123456789')]);
  expect(phones).toEqual([{value:'+989123456789',kind:'mobile'}]);
 });
 it('uses the latest ten inbound messages and never copies the organization phone from outbound replies',()=>{
  const messages=[{direction:'outbound',content_text:'شماره فروش 09123456789'},...Array.from({length:10},()=>inbound('سلام')),inbound('09351234567')];
  expect(extractInstagramContactPhones(messages)).toEqual([]);
 });
 it('prefers the most recently supplied mobile and keeps a named landline in its own customer field',()=>{
  const draft=buildInstagramContactDraft('customers',{name:'مخاطب',username:'@Person'},[inbound('شماره جدید 09351234567'),inbound('تلفن: 021-1234-5678'),inbound('09123456789')]);
  expect(draft).toMatchObject({full_name:'مخاطب',instagram_id:'person',mobile_1:'+989351234567',phone:'+982112345678'});
 });
 it('keeps two adjacent valid numbers separate and rejects order IDs, card numbers and URLs',()=>{
  expect(extractInstagramContactPhones([inbound('09123456789 09351234567')]).map(phone=>phone.value)).toEqual(['+989123456789','+989351234567']);
  expect(extractInstagramContactPhones([inbound('کد سفارش: 09123456789'),inbound('کد ملی: 9123456789'),inbound('6037991234567890'),inbound('https://example.com/09123456789'),inbound('0912345678912')])).toEqual([]);
  expect(extractInstagramContactPhones([inbound('موبایل۰۹۱۲۳۴۵۶۷۸۹')])[0]?.value).toBe('+989123456789');
 });
 it('prepares a lead without writing anything or inventing a phone when none was found',()=>{
  expect(buildInstagramContactDraft('marketing_leads',{name:'نام واقعی',username:'person'},[inbound('سلام')])).toEqual({name:'نام واقعی',instagram_id:'person',source:'instagram'});
  expect(buildInstagramContactDraft('marketing_leads',{username:'@person'},[inbound('موبایل 0098 912 345 6789')])).toMatchObject({name:'person',mobile:'+989123456789'});
 });
 it('uses text supplied by the contact instead of the caption of a shared post or reel',()=>{
  expect(extractInstagramContactPhones([{...inbound('موبایل 09123456789'),message_type:'share'}])).toEqual([]);
  expect(extractInstagramContactPhones([{...inbound('موبایل 09123456789'),message_type:'share',typed_text:'شماره من 09351234567'}])).toEqual([{value:'+989351234567',kind:'mobile'}]);
 });
});
