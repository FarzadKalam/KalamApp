import React from 'react';
import { Button, Card, Col, Collapse, Divider, Input, InputNumber, Row, Select, Space, Tag, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type {
  DeliveryTier,
  PrintAddonGroup,
  PrintAddonOption,
  PrintAddonPriceType,
  PrintMode,
} from '../../supabase/functions/external-connectors/woo-sync-config';

type Props = {
  addonGroups: PrintAddonGroup[];
  deliveryTiers: DeliveryTier[];
  onChangeAddons: (next: PrintAddonGroup[]) => void;
  onChangeTiers: (next: DeliveryTier[]) => void;
};

const BANNER_PRESET_GROUPS: PrintAddonGroup[] = [
  {
    id: 'eyelets',
    label: 'پانچ و حلقه',
    selection_type: 'single',
    applies_to_modes: ['roll_meter'],
    options: [
      { id: 'none', label: 'بدون پانچ', price_type: 'fixed', price: 0, default_selected: true },
      { id: 'corners', label: '۴ حلقه در گوشه‌ها', price_type: 'fixed', price: 40000 },
      { id: 'perimeter', label: 'حلقه دورتادور (هر ۵۰ سانت)', price_type: 'per_sqm', price: 85000 },
    ],
  },
  {
    id: 'finishing',
    label: 'خدمات تکمیلی و لیفه',
    selection_type: 'multiple',
    applies_to_modes: ['roll_meter'],
    options: [
      { id: 'sleeve', label: 'لیفه چوب‌پرچم / داربست', price_type: 'fixed', price: 60000 },
      { id: 'lamination', label: 'لمینت محافظ UV', price_type: 'percent', price: 25 },
    ],
  },
];

const OFFSET_PRESET_GROUPS: PrintAddonGroup[] = [
  {
    id: 'sides',
    label: 'نوع چاپ',
    selection_type: 'single',
    required: true,
    applies_to_modes: ['tiered_offset'],
    options: [
      { id: 'single_side', label: 'یک‌رو', price_type: 'fixed', price: 0, default_selected: true },
      { id: 'double_side', label: 'دورو', price_type: 'percent', price: 45 },
    ],
  },
  {
    id: 'coating',
    label: 'روکش و جلوه ویژه',
    selection_type: 'single',
    applies_to_modes: ['tiered_offset'],
    options: [
      { id: 'none', label: 'بدون روکش', price_type: 'fixed', price: 0, default_selected: true },
      { id: 'matt', label: 'سلفون مات مخملی', price_type: 'percent', price: 15 },
      { id: 'gloss', label: 'سلفون براق', price_type: 'percent', price: 12 },
    ],
  },
  {
    id: 'uv_spot',
    label: 'خدمات تکمیلی پس از چاپ',
    selection_type: 'multiple',
    applies_to_modes: ['tiered_offset'],
    options: [
      {
        id: 'uv',
        label: 'یووی موضعی (فقط روی سلفون مات)',
        price_type: 'percent',
        price: 20,
        conditions: [{ type: 'addon_selected', group_id: 'coating', option_id: 'matt' }],
      },
      { id: 'round_corner', label: 'دورگرد و برش خاص', price_type: 'fixed', price: 120000 },
    ],
  },
];

const DEFAULT_TIERS_PRESET: DeliveryTier[] = [
  { id: 'normal', label: 'تحویل عادی', delivery_time: '۳ تا ۴ روز کاری', price_type: 'fixed', price: 0, is_default: true },
  { id: 'urgent', label: 'تحویل فوری (۲۴ ساعته)', delivery_time: '۱ روز کاری', price_type: 'percent', price: 30 },
];

const mergeUniqueById = <T extends { id: string }>(current: T[], incoming: T[]): T[] => {
  const existing = new Set(current.map((item) => item.id));
  return [...current, ...incoming.filter((item) => !existing.has(item.id))];
};

const WooPrintAddonsEditor: React.FC<Props> = ({ addonGroups, deliveryTiers, onChangeAddons, onChangeTiers }) => {
  const addGroup = () => {
    const idx = addonGroups.length + 1;
    onChangeAddons([
      ...addonGroups,
      {
        id: `service_${idx}_${Date.now().toString(36)}`,
        label: `خدمات چاپ ${idx}`,
        selection_type: 'single',
        options: [{ id: 'opt_1', label: 'گزینه اول', price_type: 'fixed', price: 0, default_selected: true }],
      },
    ]);
  };

  const updateGroup = (gIdx: number, patch: Partial<PrintAddonGroup>) => {
    onChangeAddons(addonGroups.map((g, i) => (i === gIdx ? { ...g, ...patch } : g)));
  };

  const updateOption = (gIdx: number, oIdx: number, patch: Partial<PrintAddonOption>) => {
    onChangeAddons(
      addonGroups.map((g, i) =>
        i === gIdx
          ? { ...g, options: g.options.map((o, j) => (j === oIdx ? { ...o, ...patch } : o)) }
          : g
      )
    );
  };

  const addOption = (gIdx: number) => {
    const g = addonGroups[gIdx];
    const nextIdx = (g?.options?.length || 0) + 1;
    updateGroup(gIdx, {
      options: [
        ...(g?.options || []),
        { id: `opt_${nextIdx}_${Date.now().toString(36)}`, label: `گزینه ${nextIdx}`, price_type: 'fixed', price: 0 },
      ],
    });
  };

  const addTier = () => {
    const idx = deliveryTiers.length + 1;
    onChangeTiers([
      ...deliveryTiers,
      { id: `tier_${idx}_${Date.now().toString(36)}`, label: 'تحویل ویژه', delivery_time: '۲ روز کاری', price_type: 'fixed', price: 0 },
    ]);
  };

  const updateTier = (tIdx: number, patch: Partial<DeliveryTier>) => {
    onChangeTiers(deliveryTiers.map((t, i) => (i === tIdx ? { ...t, ...patch } : t)));
  };

  return (
    <Collapse
      size="small"
      items={[
        {
          key: 'chapirus_addons_tiers',
          label: (
            <Space wrap>
              <Typography.Text strong>خدمات تکمیلی چاپ و زمان‌های تحویل (سبک چاپیروس)</Typography.Text>
              <Tag color="blue">{addonGroups.length} گروه خدمت</Tag>
              <Tag color="purple">{deliveryTiers.length} سطح تحویل</Tag>
            </Space>
          ),
          children: (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Typography.Text type="secondary" className="text-xs">
                  مبالغ زیر را بر اساس واحد پول سازمان (مثلاً ریال یا تومان) وارد کنید؛ هنگام همگام‌سازی خودکار به تومان فروشگاه تبدیل می‌شوند.
                </Typography.Text>
                <Space wrap>
                  <Button
                    size="small"
                    onClick={() => onChangeAddons(mergeUniqueById(addonGroups, BANNER_PRESET_GROUPS))}
                  >
                    + پک آماده بنر/متری
                  </Button>
                  <Button
                    size="small"
                    onClick={() => onChangeAddons(mergeUniqueById(addonGroups, OFFSET_PRESET_GROUPS))}
                  >
                    + پک آماده افست/کارت
                  </Button>
                  <Button
                    size="small"
                    onClick={() => onChangeTiers(mergeUniqueById(deliveryTiers, DEFAULT_TIERS_PRESET))}
                  >
                    + تحویل عادی/فوری
                  </Button>
                </Space>
              </div>

              {addonGroups.map((group, gIdx) => (
                <Card
                  key={group.id}
                  size="small"
                  title={(
                    <Row gutter={[8, 8]} align="middle">
                      <Col flex="auto">
                        <Input
                          size="small"
                          value={group.label}
                          placeholder="عنوان گروه خدمت (مثلاً روکش و سلفون)"
                          onChange={(e) => updateGroup(gIdx, { label: e.target.value })}
                        />
                      </Col>
                      <Col>
                        <Select
                          size="small"
                          style={{ width: 130 }}
                          value={group.selection_type}
                          options={[
                            { value: 'single', label: 'تک‌انتخابی' },
                            { value: 'multiple', label: 'چندانتخابی' },
                          ]}
                          onChange={(v) => updateGroup(gIdx, { selection_type: v })}
                        />
                      </Col>
                      <Col>
                        <Select
                          size="small"
                          mode="multiple"
                          allowClear
                          style={{ minWidth: 160 }}
                          placeholder="همه نوع چاپ"
                          value={group.applies_to_modes || []}
                          options={[
                            { value: 'roll_meter', label: 'متری/رول' },
                            { value: 'tiered_offset', label: 'تیراژی/افست' },
                          ]}
                          onChange={(v) => updateGroup(gIdx, { applies_to_modes: v as PrintMode[] })}
                        />
                      </Col>
                      <Col>
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          onClick={() => onChangeAddons(addonGroups.filter((_, i) => i !== gIdx))}
                        />
                      </Col>
                    </Row>
                  )}
                >
                  <div className="space-y-2">
                    {group.options.map((opt, oIdx) => (
                      <Row key={opt.id} gutter={[8, 8]} align="middle">
                        <Col xs={24} sm={9}>
                          <Input
                            size="small"
                            value={opt.label}
                            placeholder="نام گزینه"
                            onChange={(e) => updateOption(gIdx, oIdx, { label: e.target.value })}
                          />
                        </Col>
                        <Col xs={12} sm={6}>
                          <Select
                            size="small"
                            className="w-full"
                            value={opt.price_type}
                            options={[
                              { value: 'fixed', label: 'مبلغ ثابت' },
                              { value: 'per_sqm', label: 'به ازای مترمربع' },
                              { value: 'percent', label: 'درصد از پایه (%)' },
                            ]}
                            onChange={(v) => updateOption(gIdx, oIdx, { price_type: v as PrintAddonPriceType })}
                          />
                        </Col>
                        <Col xs={10} sm={6}>
                          <InputNumber
                            size="small"
                            className="w-full"
                            min={0}
                            value={opt.price}
                            placeholder={opt.price_type === 'percent' ? 'درصد' : 'مبلغ'}
                            onChange={(v) => updateOption(gIdx, oIdx, { price: Number(v) || 0 })}
                          />
                        </Col>
                        <Col xs={2} sm={3} className="text-left">
                          <Button
                            size="small"
                            danger
                            disabled={group.options.length <= 1}
                            icon={<DeleteOutlined />}
                            onClick={() => updateGroup(gIdx, { options: group.options.filter((_, j) => j !== oIdx) })}
                          />
                        </Col>
                      </Row>
                    ))}
                    <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => addOption(gIdx)}>
                      افزودن گزینه
                    </Button>
                  </div>
                </Card>
              ))}

              <Button size="small" icon={<PlusOutlined />} onClick={addGroup}>
                افزودن گروه خدمات چاپ
              </Button>

              <Divider className="my-2" />

              <div className="space-y-2">
                <Typography.Text strong className="text-xs">سطوح سرعت و زمان تحویل (در فاکتور تازه‌سیستم ثبت می‌شود)</Typography.Text>
                {deliveryTiers.map((tier, tIdx) => (
                  <Row key={tier.id} gutter={[8, 8]} align="middle">
                    <Col xs={24} sm={6}>
                      <Input
                        size="small"
                        value={tier.label}
                        placeholder="عنوان (مثلاً فوری)"
                        onChange={(e) => updateTier(tIdx, { label: e.target.value })}
                      />
                    </Col>
                    <Col xs={24} sm={6}>
                      <Input
                        size="small"
                        value={tier.delivery_time}
                        placeholder="زمان تحویل (مثلاً ۱ روز کاری)"
                        onChange={(e) => updateTier(tIdx, { delivery_time: e.target.value })}
                      />
                    </Col>
                    <Col xs={12} sm={5}>
                      <Select
                        size="small"
                        className="w-full"
                        value={tier.price_type}
                        options={[
                          { value: 'fixed', label: 'افزایش ثابت' },
                          { value: 'percent', label: 'درصد (%)' },
                        ]}
                        onChange={(v) => updateTier(tIdx, { price_type: v })}
                      />
                    </Col>
                    <Col xs={10} sm={5}>
                      <InputNumber
                        size="small"
                        className="w-full"
                        min={0}
                        value={tier.price}
                        onChange={(v) => updateTier(tIdx, { price: Number(v) || 0 })}
                      />
                    </Col>
                    <Col xs={2} sm={2} className="text-left">
                      <Button
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => onChangeTiers(deliveryTiers.filter((_, i) => i !== tIdx))}
                      />
                    </Col>
                  </Row>
                ))}
                <Button size="small" icon={<PlusOutlined />} onClick={addTier}>
                  افزودن سطح زمان تحویل
                </Button>
              </div>
            </div>
          ),
        },
      ]}
    />
  );
};

export default WooPrintAddonsEditor;
