import createClient from 'openapi-fetch';
import type { paths } from '../../../api/generated/schema';

/**
 * The API's origin: VITE_API_URL, set when the page is built for a host where the API has its own
 * address (DP-4); empty, calls are same-origin and the dev server proxies them. The requests and
 * the live connection both read it here.
 */
export const API_URL = import.meta.env.VITE_API_URL ?? '';

/** Typed from the contract. */
export const api = createClient<paths>({ baseUrl: API_URL });

export { attempt, failureMessage, type Failure, type Result } from './outcome';
