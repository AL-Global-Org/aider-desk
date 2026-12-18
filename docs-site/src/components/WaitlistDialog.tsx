import { type FormEvent, useEffect, useRef, useState } from 'react';
import styles from './EarlyAccessSection.module.css';

const WAITLIST_URL = 'https://aiderdesk-waitlist.fra.appwrite.run';

export enum Product {
  Teams = 'Teams',
  Cloud = 'Cloud',
}

type Props = {
  product: Product;
  onClose: () => void;
};

export const WaitlistDialog = ({ product, onClose }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const handleClose = () => dialog.current?.close();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(WAITLIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.get('email'), product: form.get('product'), website: form.get('website') }),
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 400) {
        setError('Check your email address and try again.');
      } else if (response.status === 429) {
        setError('Too many requests. Please try again in a minute.');
      } else if (response.ok && (await response.json()).ok === true) {
        setJoined(true);
      } else {
        setError('Could not join the waitlist. Please try again.');
      }
    } catch {
      setError('Could not reach the waitlist. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} className={styles.dialog} aria-labelledby="waitlist-title">
      <h2 id="waitlist-title">Early Access Waitlist</h2>
      {joined ? (
        <p role="status">You’re on the list! We’ll email you when early access opens.</p>
      ) : (
        <form onSubmit={handleSubmit}>
          <label>
            Email address
            <input
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              maxLength={254}
              disabled={submitting}
              required
            />
          </label>
          <input type="text" name="website" hidden tabIndex={-1} autoComplete="off" />
          <label>
            I’m interested in
            <select name="product" defaultValue={product.toLowerCase()} disabled={submitting}>
              <option value="teams">AiderDesk Teams</option>
              <option value="cloud">AiderDesk Cloud</option>
              <option value="both">Both Teams and Cloud</option>
            </select>
          </label>
          <p>
            By joining, you agree that Magiksoft may store your email and selection in the EU to measure interest and
            contact you about early access only.
          </p>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <button className={styles.primary} type="submit" disabled={submitting}>
            {submitting ? 'Joining…' : 'Join Waitlist'}
          </button>
        </form>
      )}
      <button type="button" className={styles.close} onClick={handleClose}>
        {joined ? 'Done' : 'Close'}
      </button>
    </dialog>
  );
};
