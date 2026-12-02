import React from 'react';
import { Button,Space,Statistic,Typography } from 'antd';
import { InstagramOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useInstagramConnections } from '../../hooks/useInstagramConnections';
import { INSTAGRAM_CONNECTIONS_PATH } from '../../utils/instagramConnections';
export default function InstagramCapacityCard({onPurchase}:{onPurchase?:(enabled:boolean)=>void}) {
  const query=useInstagramConnections(),navigate=useNavigate(),capacity=query.data?.capacity;
  return <div aria-busy={query.isFetching}>
    <Statistic title="پیج‌های اینستاگرام" value={capacity?.used||0} suffix={capacity?.unlimited?' / نامحدود':` / ${capacity?.total||0}`} prefix={<InstagramOutlined className="text-pink-600"/>}/>
    {query.error?<Typography.Text type="danger">وضعیت اتصال بارگذاری نشد.</Typography.Text>:<Typography.Text type="secondary" className="text-xs">{capacity?.enabled?'اولین پیج همراه دسترسی اینستاگرام است.':'اینستاگرام را برای سازمان فعال کنید.'}</Typography.Text>}
    <Space wrap className="mt-3"><Button size="small" onClick={()=>navigate(INSTAGRAM_CONNECTIONS_PATH)}>مدیریت اتصال‌ها</Button>
      {!capacity?.unlimited && onPurchase?<Button size="small" type="primary" onClick={()=>onPurchase(capacity?.enabled===true)}>{capacity?.enabled?'خرید پیج بیشتر':'فعال‌سازی اینستاگرام'}</Button>:null}</Space>
  </div>;
}
