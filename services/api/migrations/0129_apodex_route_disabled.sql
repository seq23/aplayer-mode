-- apodex/apodex-1.1-mini:free left OpenRouter (HTTP 404, checked 2026-12-24). It served no member.
update public.model_routes set status = 'disabled', updated_at = now() where route_id = 'or_apodex_1_1_mini_novita_free' and status = 'candidate';
