import type {Locale} from './scene-schema';
import {geminiKey,type StudioMode} from './provider';
export type NarrationProof={kind:'neural';locale:Locale;provider:string};
export type CreativeProof={kind:'ai';visuals:'generated'|'provided'};

export function localVoicePort(){
 const p=process.env.WATAD_VOXCPM_PORT?.trim();
 if(!p||!/^\d{4,5}$/.test(p))return undefined;
 const n=Number(p);return n>=1024&&n<=65535?n:undefined;
}
export function professionalLocales(mode:StudioMode):Locale[]{
 // Opt-in only after script/art/voice have been validated for this installation.
 if(process.env.WATAD_PROFESSIONAL!=='1'||mode==='demo')return [];
 const qualified=new Set((process.env.WATAD_PROFESSIONAL_LOCALES||'').split(',').map(x=>x.trim()));
 if(mode==='live'&&geminiKey())return (['ar','en'] as const).filter(x=>qualified.has(x));
 if(mode==='local'&&localVoicePort()&&process.env.WATAD_OLLAMA_MODEL?.trim())return (['ar','en'] as const).filter(x=>qualified.has(x));
 return [];
}
export function neuralProof(mode:Exclude<StudioMode,'demo'>,locale:Locale):NarrationProof{
 return {kind:'neural',locale,provider:mode==='live'?'google-gemini-tts':'voxcpm2-local'};
}
