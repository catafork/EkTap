import { useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Loader2 } from 'lucide-react';
import { errorText, post } from '@/api';
import { Button } from '@/components/Button';
import { Field, Notice, PageHeader, Panel, TextInput, TextLink, textOf } from '@/components/kit';
import { useLocale } from '@/i18n/lang';

/** Where this page sends the passenger back into the EkTap app, which then reloads the wallet. */
const APP_RETURN = 'np.ektap.customer://card-linked';

/**
 * Link a card that has been used before, with the code EkTap gives for it. The
 * EkTap app opens this page as /wallet/link?card=<uid>&from=app, since the app
 * has no place for the code: once linked, a button takes the passenger back.
 */
export function LinkCard() {
  const { lang, t } = useLocale();
  const [params] = useSearchParams();
  const fromApp = params.get('from') === 'app';
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [linked, setLinked] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    try {
      await post('/wallet/cards', { cardUid: textOf(form, 'number'), code: textOf(form, 'code') });
      setLinked(true);
    } catch (error) {
      setProblem(errorText(error, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('Link a card with a code', 'कोडले कार्ड लिङ्क गर्नुहोस्')}>
        {t(
          'A card that has been used before needs the linking code EkTap gives you.',
          'पहिले प्रयोग भइसकेको कार्डलाई EkTap ले दिने लिङ्क कोड चाहिन्छ।',
        )}
      </PageHeader>
      <Panel title={t('Card and code', 'कार्ड र कोड')}>
        {linked ? (
          <div className="space-y-4">
            <Notice tone="good">{t('The card is linked to your account.', 'कार्ड तपाईंको खातामा लिङ्क भयो।')}</Notice>
            {fromApp ? (
              <Button asChild size="lg">
                <a href={APP_RETURN}>{t('Back to the EkTap app', 'EkTap एपमा फर्कनुहोस्')}</a>
              </Button>
            ) : (
              <TextLink to="/wallet">{t('See my cards', 'मेरा कार्डहरू हेर्नुहोस्')}</TextLink>
            )}
          </div>
        ) : (
          <form onSubmit={submit} className="max-w-md space-y-4">
            <Field label={t('Card number', 'कार्ड नम्बर')}>
              <TextInput
                name="number"
                required
                autoComplete="off"
                defaultValue={params.get('card') ?? ''}
                placeholder="04DE 0000 0000 0001"
                className="font-mono uppercase placeholder:normal-case"
              />
            </Field>
            <Field label={t('Linking code', 'लिङ्क कोड')}>
              <TextInput name="code" required autoComplete="off" autoFocus className="font-mono uppercase" />
            </Field>
            {problem && <Notice tone="bad">{problem}</Notice>}
            <Button type="submit" size="lg" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {t('Link card', 'लिङ्क गर्नुहोस्')}
            </Button>
          </form>
        )}
      </Panel>
    </div>
  );
}
