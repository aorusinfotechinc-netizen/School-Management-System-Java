// Re-export SchoolDesk OTP JWT authFetch so all modules share the single token client.
export { authFetch, getStoredToken, setStoredToken, clearStoredToken } from './auth-client.ts';
