/** This Browser PKCE key is public. Do not set a Dropbox client secret here. */
export function onRequestGet({env}) {
 const key=String(env.RAJA_DROPBOX_APP_KEY||'');
 return Response.json({key:/^[A-Za-z0-9]{8,64}$/.test(key)?key:''},{
  headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
 });
}
