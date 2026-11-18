import type { Locator, Page } from '@playwright/test';

/**
 * Where the session state shows depends on the layout (WP-18, no duplicated controls). Phones (up to 640 px wide,
 * not a short landscape) show it once, in the fixed bottom bar: "Account" with a session, "Sign in" without.
 * Sign out lives on the account page there. From 641 px the top bar keeps Sign in, Sign up and Sign out.
 */
export const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1280) <= 640;

/** Visible while signed in; hidden once signed out. */
export const signedInMarker = (page: Page): Locator =>
  isPhone(page)
    ? page.locator('bottom-nav').getByRole('link', { name: 'Account' })
    : page.locator('travel-nav').getByRole('button', { name: 'Sign out' });

/** The visitor's way in: the bottom bar's fourth item on a phone, the top bar's button otherwise. */
export const signInControl = (page: Page): Locator =>
  isPhone(page)
    ? page.locator('bottom-nav').getByRole('button', { name: 'Sign in' })
    : page.locator('travel-nav').getByRole('button', { name: 'Sign in' });

/** Sign up from the landing page: the hero button on a phone (the top bar no longer carries it), the top bar otherwise. */
export const signUpControl = (page: Page): Locator =>
  isPhone(page) ? page.locator('#landing-signup-btn') : page.locator('travel-nav').getByRole('button', { name: 'Sign up' });
