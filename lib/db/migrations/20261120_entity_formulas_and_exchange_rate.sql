BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE crm.eto_design_formula_changes ADD COLUMN IF NOT EXISTS entity text NOT NULL DEFAULT 'TOUS';
ALTER TABLE crm.eto_assembly_formula_changes ADD COLUMN IF NOT EXISTS entity text NOT NULL DEFAULT 'TOUS';
ALTER TABLE crm.eto_engineering_outputs ADD COLUMN IF NOT EXISTS design_cost_currency text NOT NULL DEFAULT 'USD';
ALTER TABLE crm.eto_price_calculator_settings ADD COLUMN IF NOT EXISTS usd_to_gbp_rate text;
COMMIT;
