export const credentialsValid = body => typeof body?.email === 'string' && typeof body?.password === 'string' && body.password.length >= 8;

export const registrationValid = body => credentialsValid(body) && !!body.email.trim() &&
  typeof body.username === 'string' && !!body.username.trim() && body.username.trim().length <= 40;

export const accountClaims = user => ({ uid: String(user._id), email: user.email, name: user.username || user.email });
