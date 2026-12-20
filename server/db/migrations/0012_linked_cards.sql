-- A card that is linked or unlinked changed too: phones only ride on linked cards.
DROP TRIGGER "cards_touch" ON "cards";--> statement-breakpoint
CREATE TRIGGER cards_touch
  BEFORE UPDATE OF tier, tier_expiry, status, holder_id ON cards
  FOR EACH ROW EXECUTE FUNCTION touch_card();
