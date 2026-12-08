# Subject generation rework

## Compatibility
Existing deal.subject and paymentPurpose remain authoritative when manually edited. No database migration or bulk rewrite. Template placeholders retain their existing semantics. New grammatical variants must be opt-in until validated.

## Context matrix
- Business supply: subject after colon identifies goods; payment uses genitive after «за поставку».
- Business services: subject after colon identifies services; payment must avoid repeating «услуги».
- NPD and GPH: role in genitive after «оказать услугу:»; retain existing project context.
- Specification, invoice, UPD: original item names, descriptions, units and quantities.
- Acts: existing contract reference and performance period; no invented delivery or acceptance facts.
- Unknown/mixed goods and services: retain original text and request review; do not infer legal contract type.

## Reference cases
Historical contracts: Многоликий Татарстан (role of project manager, logistics, exhibition stand), Тотальный диктант (coordinator, printed products and design), День Победы (flowers and gift sets, logistics and equipment rental), ИЭС (project manager under GPH). Historical errors are not normative.

## Release gate
Unit tests, actual DOCX template output inspection, custom templates, payment XLS, manual overrides, estimate refresh, annual project profiles, uniform cache version, deployment confirmation. Production data must not be used for destructive tests.
