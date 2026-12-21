-- Phase 668: Register self-hosted TazeSystem Persian STT (faster-whisper-small)
-- as a shared platform model available across all LLM routing modes and set it
-- as the default voice_input engine for all organizations (organizations can still
-- change it freely from AI Settings).

BEGIN;

-- 1) Remove voice_input from other models' default_capability_tags
UPDATE public.ai_model_catalog
SET metadata = jsonb_set(
      coalesce(metadata, '{}'::jsonb),
      '{default_capability_tags}',
      coalesce(
        (SELECT jsonb_agg(tag)
         FROM jsonb_array_elements_text(coalesce(metadata->'default_capability_tags', '[]'::jsonb)) AS tag
         WHERE tag <> 'voice_input'),
        '[]'::jsonb
      ),
      true
    ),
    updated_at = now()
WHERE id <> 'tazesystem::faster-whisper-small'
  AND coalesce(metadata->'default_capability_tags', '[]'::jsonb) ? 'voice_input';

-- 2) Upsert TazeSystem self-hosted Persian STT into ai_model_catalog
INSERT INTO public.ai_model_catalog (
  id,
  provider,
  display_name_fa,
  capability_tags,
  input_usd_per_1m,
  cached_input_usd_per_1m,
  output_usd_per_1m,
  specific_cost_usd,
  specific_cost_unit,
  exchange_rate_irt,
  margin_percent,
  is_active,
  is_coming_soon,
  pricing_source,
  pricing_updated_at,
  metadata
)
VALUES (
  'tazesystem::faster-whisper-small',
  'tazesystem',
  'تبدیل صوت به متن تازه‌سیستم (فارسی)',
  ARRAY['voice_input']::text[],
  0,
  0,
  0,
  0,
  'per_minute',
  0,
  0,
  true,
  false,
  'self_hosted',
  now(),
  jsonb_build_object(
    'api_route', 'audio_transcriptions',
    'tier', 'economy',
    'engine', 'faster-whisper-small',
    'upstream_model', 'Systran/faster-whisper-small',
    'language', 'fa',
    'self_hosted', true,
    'requires_api_key', false,
    'is_default_model', true,
    'default_capability_tags', jsonb_build_array('voice_input')
  )
)
ON CONFLICT (id) DO UPDATE SET
  provider = EXCLUDED.provider,
  display_name_fa = EXCLUDED.display_name_fa,
  capability_tags = EXCLUDED.capability_tags,
  input_usd_per_1m = EXCLUDED.input_usd_per_1m,
  cached_input_usd_per_1m = EXCLUDED.cached_input_usd_per_1m,
  output_usd_per_1m = EXCLUDED.output_usd_per_1m,
  specific_cost_usd = EXCLUDED.specific_cost_usd,
  specific_cost_unit = EXCLUDED.specific_cost_unit,
  margin_percent = EXCLUDED.margin_percent,
  is_active = true,
  is_coming_soon = false,
  pricing_source = EXCLUDED.pricing_source,
  metadata = EXCLUDED.metadata,
  updated_at = now();

-- 3) Set as central default for voice_input across all routing scopes
INSERT INTO public.saas_ai_default_models (slot_key, model_id, notes_fa, updated_at)
VALUES
  ('voice_input', 'tazesystem::faster-whisper-small', 'سرویس داخلی و رایگان تبدیل صوت به متن فارسی تازه‌سیستم', now()),
  ('tars::voice_input', 'tazesystem::faster-whisper-small', 'سرویس داخلی و رایگان تبدیل صوت به متن فارسی تازه‌سیستم', now()),
  ('avalai::voice_input', 'tazesystem::faster-whisper-small', 'سرویس داخلی و رایگان تبدیل صوت به متن فارسی تازه‌سیستم', now()),
  ('combined::voice_input', 'tazesystem::faster-whisper-small', 'سرویس داخلی و رایگان تبدیل صوت به متن فارسی تازه‌سیستم', now())
ON CONFLICT (slot_key) DO UPDATE SET
  model_id = EXCLUDED.model_id,
  notes_fa = EXCLUDED.notes_fa,
  updated_at = now();

-- 4) Enable voice_input and set TazeSystem STT as the default selection for all existing organizations
UPDATE public.org_ai_settings
SET selected_models = jsonb_set(coalesce(selected_models, '{}'::jsonb), '{voice_input}', to_jsonb('tazesystem::faster-whisper-small'::text), true),
    feature_flags = jsonb_set(coalesce(feature_flags, '{}'::jsonb), '{voice_input}', 'true'::jsonb, true),
    updated_at = now();

UPDATE public.org_ai_provider_preferences
SET preferences = jsonb_set(
      coalesce(preferences, '{}'::jsonb),
      '{selected_models,voice_input}',
      to_jsonb('tazesystem::faster-whisper-small'::text),
      true
    )
WHERE scope = 'settings'
  AND jsonb_typeof(coalesce(preferences->'selected_models', '{}'::jsonb)) = 'object';

-- 5) Ensure organizations that do not yet have an org_ai_settings row inherit cleanly on first load
INSERT INTO public.org_ai_settings (org_id, selected_models, feature_flags, require_human_approval, default_margin_percent)
SELECT
  o.id,
  jsonb_build_object('voice_input', 'tazesystem::faster-whisper-small'),
  jsonb_build_object(
    'dashboard_chat', true,
    'record_chat', true,
    'customer_reply_suggestion', true,
    'document_analysis', true,
    'workflow_ai_prompt', true,
    'web_search', false,
    'voice_input', true,
    'voice_output', false,
    'image_generation', false,
    'video_generation', true,
    'voip_auto_reply', false
  ),
  true,
  30
FROM public.organizations o
LEFT JOIN public.org_ai_settings s ON s.org_id = o.id
WHERE s.org_id IS NULL
ON CONFLICT (org_id) DO NOTHING;

COMMIT;
