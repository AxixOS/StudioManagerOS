import { getTranslations } from 'next-intl/server';

/** A preview of a page that does not exist, or that this person may not edit. */
export default async function DraftNotFound() {
  const t = await getTranslations();
  return (
    <>
      <h1>{t('shell.notFound.heading')}</h1>
      <p>{t('shell.notFound.body')}</p>
    </>
  );
}
