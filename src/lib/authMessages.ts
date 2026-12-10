// Supabase Auth error text, turned into messages a shop owner can act on.

export const MIN_PASSWORD = 10;

export const authMessage = (msg: string): string => {
  if (/invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link.';
  if (/already registered|already been registered/i.test(msg)) return 'An account with this email already exists. Sign in instead.';
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/Failed to fetch|network/i.test(msg)) return 'Cannot reach the server. Check your internet connection.';
  if (/captcha/i.test(msg)) return 'The security check failed or expired. Complete it again and retry.';
  if (/weak|pwned|leaked/i.test(msg)) return 'This password is too weak or has appeared in a data breach. Choose another one.';
  if (/same.*password|different from the old/i.test(msg)) return 'Choose a password you have not used before.';
  if (/invalid.*(code|totp)|code.*(invalid|expired)/i.test(msg)) return 'That code is not correct or has expired. Try the latest code from your app.';
  return msg;
};
