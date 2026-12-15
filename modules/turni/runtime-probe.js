'use strict';

/** Internal readiness probe for the future central Apps Script adapter.
 * No storage, network, logging, trigger, or public entrypoint.
 * Passing in Node only proves the probe contract, not Apps Script support.
 */
const TurniRuntimeProbe=(()=>{
  function digestFromUtilities(U){
    if(!U||typeof U.computeDigest!=='function'||!U.DigestAlgorithm||!U.Charset)
      throw Error('TURNI_RUNTIME_UNAVAILABLE');
    return value=>{
      if(typeof value!=='string')throw Error('TURNI_RUNTIME_INPUT');
      const bytes=U.computeDigest(U.DigestAlgorithm.SHA_256,value,U.Charset.UTF_8);
      if(!Array.isArray(bytes)||bytes.length!==32||bytes.some(x=>!Number.isInteger(x)||x< -128||x>255))
        throw Error('TURNI_RUNTIME_DIGEST_INVALID');
      return bytes.map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
    };
  }
  function check(D,R,P,U){
    const digest=digestFromUtilities(U);
    if(digest('abc')!=='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
      throw Error('TURNI_RUNTIME_DIGEST_MISMATCH');
    if(D.instant('2027-01-15T09:30+01:00')!==Date.parse('2027-01-15T08:30:00Z')||
      D.instant('2027-07-15T09:30+02:00')!==Date.parse('2027-07-15T07:30:00Z'))
      throw Error('TURNI_RUNTIME_TIMEZONE_MISMATCH');
    const a=R.encode(D.empty(),digest);
    if(R.decode(a,digest).version!==0||P.initialRows(R,D,digest).meta[1][2]!==a.digest)
      throw Error('TURNI_RUNTIME_CODEC_MISMATCH');
    return {ok:true,timezone:'Europe/Rome',schemaVersion:R.schemaVersion};
  }
  return Object.freeze({digestFromUtilities,check});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniRuntimeProbe;
