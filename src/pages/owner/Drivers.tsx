import { useState } from 'react';
import { Check, Copy, Plus } from 'lucide-react';
import type { OwnerDriver, OwnerOperator, OwnerPhone } from '../../../shared/api';
import { listOf, post, useList, useLoad } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  Cell,
  Field,
  ListBody,
  LoadFailed,
  Notice,
  PageHeader,
  Panel,
  Plate,
  Select,
  Table,
  Tag,
  TextInput,
  textOf,
} from '@/components/kit';
import { useLocale } from '@/i18n/lang';

const loadOperators = () => listOf<OwnerOperator>('/owner/operators');

function Code({ code }: { code: string }) {
  const { t } = useLocale();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={copied ? t('Copied', 'कपी भयो') : t('Copy', 'कपी गर्नुहोस्')}
      onClick={() => {
        void navigator.clipboard.writeText(code).then(() => setCopied(true));
      }}
      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-3 font-mono text-base font-bold md:min-h-9 tracking-widest text-accent-foreground"
    >
      {code}
      {copied ? <Check className="size-4" /> : <Copy className="size-4 opacity-60" />}
    </button>
  );
}

export function Drivers() {
  const { t, dateTime } = useLocale();
  const { data: operators, failed, reload } = useLoad(loadOperators);
  const drivers = useList<OwnerDriver>('/owner/drivers');
  const phones = useList<OwnerPhone>('/owner/phones');
  return (
    <>
      <PageHeader
        title={t('Drivers and phones', 'चालक र फोनहरू')}
        actions={
          <ActionDialog
            trigger={
              <Button size="lg" disabled={!operators?.length}>
                <Plus />
                {t('Add a driver', 'चालक थप्नुहोस्')}
              </Button>
            }
            title={t('Add a driver', 'चालक थप्नुहोस्')}
            description={t(
              'They get a code of their own, to sign in on the EkTap Conductor app.',
              'EkTap Conductor एपमा साइन इन गर्न उनले आफ्नै कोड पाउँछन्।',
            )}
            submit={t('Add', 'थप्नुहोस्')}
            onSubmit={async (form) => {
              await post('/owner/drivers', {
                operatorId: textOf(form, 'operatorId'),
                name: textOf(form, 'name'),
              });
              await drivers.reload();
            }}
          >
            {(operators?.length ?? 0) > 1 ? (
              <Field label={t('Company', 'कम्पनी')}>
                <Select name="operatorId">
                  {operators?.map((operator) => (
                    <option key={operator.id} value={operator.id}>
                      {operator.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <input type="hidden" name="operatorId" value={operators?.[0]?.id ?? ''} />
            )}
            <Field label={t('Name', 'नाम')}>
              <TextInput name="name" required autoComplete="off" />
            </Field>
          </ActionDialog>
        }
      >
        {t(
          'A driver types their code into the app at the start of each shift, and is paid for the trips taken with it.',
          'चालकले काम सुरु गर्दा एपमा आफ्नो कोड लेख्छन्, र त्यसबाट भएका यात्राको हिस्सा पाउँछन्।',
        )}
      </PageHeader>
      {operators === null && failed && (
        <LoadFailed
          what={t(
            'Could not load your companies, so a driver cannot be added yet.',
            'कम्पनी लोड भएन, त्यसैले अहिले चालक थप्न मिल्दैन।',
          )}
          onRetry={() => void reload()}
        />
      )}
      {operators?.length === 0 && (
        <Notice>
          {t(
            'You can add a driver once EkTap has set up your company.',
            'EkTap ले तपाईंको कम्पनी सेटअप गरेपछि चालक थप्न सक्नुहुन्छ।',
          )}
        </Notice>
      )}

      <Panel title={t('Drivers', 'चालकहरू')}>
        <ListBody list={drivers} empty={t('No drivers yet. Add your first one with the button above.', 'अहिलेसम्म चालक छैनन्। माथिको बटनबाट पहिलो चालक थप्नुहोस्।')}>
          {(items) => (
            <Table head={[t('Name', 'नाम'), t('Sign-in code', 'साइन इन कोड'), '']}>
              {items.map((driver) => (
                <tr key={driver.id} className={driver.status === 'DISABLED' ? 'opacity-60' : ''}>
                  <Cell className="font-semibold">{driver.name}</Cell>
                  <Cell>
                    {driver.status === 'ACTIVE' ? (
                      <Code key={driver.code} code={driver.code} />
                    ) : (
                      <Tag>{t('Disabled', 'बन्द')}</Tag>
                    )}
                  </Cell>
                  <Cell>
                    {driver.status === 'ACTIVE' && (
                      <span className="flex justify-end gap-1">
                        <ActionDialog
                          trigger={<Button variant="ghost">{t('New code', 'नयाँ कोड')}</Button>}
                          title={t(`New code for ${driver.name}?`, `${driver.name} लाई नयाँ कोड दिने?`)}
                          description={t(
                            'The old one stops working. Phones that are signed in already stay signed in.',
                            'पुरानो कोडले काम गर्दैन। पहिले नै साइन इन भएका फोन साइन इन नै रहन्छन्।',
                          )}
                          submit={t('Make a new code', 'नयाँ कोड बनाउनुहोस्')}
                          onSubmit={async () => {
                            await post(`/owner/drivers/${driver.id}/new-code`);
                            await drivers.reload();
                          }}
                        />
                        <ActionDialog
                          trigger={<Button variant="ghost">{t('Disable', 'बन्द गर्नुहोस्')}</Button>}
                          title={t(`Disable ${driver.name}?`, `${driver.name} लाई बन्द गर्ने?`)}
                          description={t(
                            'Their code stops working for good. Sign their phone out below as well, if they still have it.',
                            'उनको कोडले सधैंका लागि काम गर्दैन। फोन अझै उनीसँग छ भने तल गएर त्यो पनि साइन आउट गर्नुहोस्।',
                          )}
                          submit={t('Disable', 'बन्द गर्नुहोस्')}
                          danger
                          onSubmit={async () => {
                            await post(`/owner/drivers/${driver.id}/disable`);
                            await drivers.reload();
                          }}
                        />
                      </span>
                    )}
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>

      <Panel
        title={t('Phones', 'फोनहरू')}
        hint={t('Each sign-in on the app, the latest first.', 'एपमा भएका साइन इन, पछिल्लो सबैभन्दा माथि।')}
      >
        <ListBody list={phones} empty={t('No phone has signed in yet. A driver signs in on the app with their code.', 'अहिलेसम्म कुनै फोन साइन इन भएको छैन। चालकले एपमा आफ्नो कोडले साइन इन गर्छन्।')}>
          {(items) => (
            <Table
              head={[
                t('Driver', 'चालक'),
                t('Bus', 'बस'),
                t('Signed in', 'साइन इन'),
                t('Last in touch', 'पछिल्लो सम्पर्क'),
                '',
              ]}
            >
              {items.map((phone) => (
                <tr key={phone.id}>
                  <Cell className="font-semibold">{phone.driver.name}</Cell>
                  <Cell>
                    <Plate>{phone.vehicle.plate}</Plate>
                  </Cell>
                  <Cell className="whitespace-nowrap">{dateTime(phone.pairedAt)}</Cell>
                  <Cell className="whitespace-nowrap">
                    {phone.lastSyncAt === null ? t('Never', 'कहिल्यै भएको छैन') : dateTime(phone.lastSyncAt)}
                  </Cell>
                  <Cell className="text-right">
                    {phone.status === 'REVOKED' ? (
                      <Tag>{t('Signed out', 'साइन आउट')}</Tag>
                    ) : (
                      <ActionDialog
                        trigger={<Button variant="ghost">{t('Sign out', 'साइन आउट')}</Button>}
                        title={t(
                          `Sign out ${phone.driver.name}’s phone?`,
                          `${phone.driver.name} को फोन साइन आउट गर्ने?`,
                        )}
                        description={t(
                          'It stops taking fares. Trips it has not sent yet still arrive for 24 hours.',
                          'यसले भाडा लिन छोड्छ। पठाउन बाँकी यात्रा २४ घण्टासम्म आइपुग्छन्।',
                        )}
                        submit={t('Sign it out', 'साइन आउट गर्नुहोस्')}
                        danger
                        onSubmit={async () => {
                          await post(`/owner/phones/${phone.id}/revoke`);
                          await phones.reload();
                        }}
                      />
                    )}
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
