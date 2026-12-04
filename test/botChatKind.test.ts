import {describe,it,expect} from 'vitest';
import {isBotGroupChat} from '../supabase/functions/_shared/bot-chat-kind';
describe('Provider chat classification',()=>{
 it('keeps a named private chat direct',()=>expect(isBotGroupChat('private','123','Person name')).toBe(false));
 it('honors private type over username prefix guesses',()=>expect(isBotGroupChat('private','ch-person','Person name')).toBe(false));
 it('keeps Rubika user GUIDs direct even when they have a chat title',()=>expect(isBotGroupChat('', 'u0person', 'Person name')).toBe(false));
 it.each(['group','supergroup','channel'])('keeps explicit %s without a title',type=>expect(isBotGroupChat(type,'123','')).toBe(true));
 it('retains legacy messenger group detection when type is absent',()=>{
  expect(isBotGroupChat('','g0abc','')).toBe(true);expect(isBotGroupChat('','123','Team')).toBe(true);expect(isBotGroupChat('','123','')).toBe(false);
 });
});
