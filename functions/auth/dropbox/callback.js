export function onRequestGet({request}) {
 const url=new URL(request.url),p=new URLSearchParams();
 const state=url.searchParams.get('state'),code=url.searchParams.get('code');
 if (state&&/^[a-z0-9_-]{30,80}$/i.test(state)) p.set('state',state);
 if (code&&/^[a-z0-9_-]{8,512}$/i.test(code)) p.set('code',code);
 else p.set('error','denied');
 return new Response(null,{status:303,headers:{Location:'/#raja-dropbox='+encodeURIComponent(p.toString()),'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}});
}
