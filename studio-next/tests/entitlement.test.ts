import {registerHooks} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
registerHooks({resolve(name,ctx,next){if(name.startsWith('.')&&!/\.[a-z]+$/i.test(name)&&ctx.parentURL?.endsWith('.ts'))return next(name+'.ts',ctx);return next(name,ctx);}});
const {eligible,hasCloudEntitlement}=await import(new URL('../lib/entitlement.ts',import.meta.url).href) as typeof import('../lib/entitlement');
test('entitlement policy accepts only the matching paid product, account and active state',()=>{
 const now=Date.now(),token='22B2A03E-9173-418B-A9C6-E933048EAAC6', allowed=new Set(['watad.monthly']);
 const base={transactionId:'12345678',productId:'watad.monthly',appAccountToken:token.toLowerCase(),inAppOwnershipType:'PURCHASED',type:'Auto-Renewable Subscription',expiresDate:now+10_000};
 assert.equal(eligible(base,token,allowed,now),true);
 for(const extra of [{revocationDate:now},{expiresDate:now},{appAccountToken:'wrong'},{inAppOwnershipType:'FAMILY_SHARED'},{productId:'different'},{isUpgraded:true}]){
  assert.equal(eligible({...base,...extra},token,allowed,now),false);
 }
});
test('missing account and unconfigured purchase state fail closed',async()=>{
 assert.equal(await hasCloudEntitlement('anonymous'),false);
});
