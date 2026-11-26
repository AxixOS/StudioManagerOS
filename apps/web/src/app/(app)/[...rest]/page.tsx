import { notFound } from 'next/navigation';

/**
 * Any address of the app that no page answers. The admin and the public sites
 * have separate root layouts, so there is no single place for a "not found"
 * page; this route catches what is left and hands it to the admin's own.
 */
export default function UnknownAppPage(): never {
  notFound();
}
