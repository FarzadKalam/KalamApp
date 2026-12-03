import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, it, expect } from 'vitest';
import InstagramConversationTags from './InstagramConversationTags';

afterEach(cleanup);
describe('Instagram conversation tag summary',()=>{
  it('shows one configured colored tag and makes remaining tags accessible by click',async()=>{
    render(<InstagramConversationTags compact values={['sales','vip','review']} catalog={{sales:{title:'فروش',color:'#ff6600'},vip:{title:'ویژه',color:'purple'},review:{title:'پیگیری',color:'green'}}} />);
    expect(screen.getByText('فروش')).toHaveStyle({backgroundColor:'#ff6600'});
    expect(screen.queryByText('ویژه')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'نمایش 2 برچسب دیگر'}));
    expect(await screen.findByText('ویژه')).toBeVisible();
    expect(await screen.findByText('پیگیری')).toBeVisible();
  });
});
