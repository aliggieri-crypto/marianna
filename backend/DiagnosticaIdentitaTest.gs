/**
 * Diagnostica identità — progetto Apps Script autonomo e senza archivio.
 * NON aggiungere al portale Marianna o al backend pubblico.
 * App web: Esegui come «Utente che accede».
 * Non richiede SPREADSHEET_ID, Drive o proprietà segrete.
 */
function doGet() {
  const who = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  // Nessuna email privata nel repository pubblico.
  // Questa pagina verifica che Google esponga l'identità, non i permessi.
  const role = who ? 'Identità Google disponibile' :
    'Identità Google non disponibile';
  const status = who ? 'Identità rilevata' : 'Identità non disponibile';
  const safe = function(s) {
    return String(s).replace(/[&<>"']/g, function(c) {
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  };
  return HtmlService.createHtmlOutput(
    '<!doctype html><html lang="it"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>Marianna · verifica account</title>'+
    '<style>body{margin:0;background:#fcfaf5;color:#322a2b;'+
    'font:16px/1.6 system-ui,sans-serif}header{background:#8e1f2f;'+
    'color:white;padding:22px;border-bottom:4px solid #f0bc42}'+
    'main{padding:24px;max-width:660px;margin:35px auto;background:#fff;'+
    'border-radius:18px;border:1px solid #eadfd8}h1{font-size:25px}'+
    '.status{background:#fff1c8;color:#54121e;padding:12px;border-radius:12px}'+
    'p{overflow-wrap:anywhere}</style></head><body>'+
    '<header><h1>Verifica account Google</h1></header>'+
    '<main><p>Questa pagina verifica soltanto l’identità: non legge dati del gestionale.</p>'+
    '<p class="status"><strong>'+safe(status)+'</strong></p>'+
    '<p>Account rilevato: <strong>'+safe(who || 'non disponibile')+'</strong></p>'+
    '<p>Esito diagnostico: <strong>'+safe(role)+'</strong></p>'+
    '<p>Non inserire dati personali, codici o password in questa pagina.</p>'+
    '</main></body></html>'
  ).setTitle('Marianna · diagnostica accesso')
   .addMetaTag('viewport','width=device-width, initial-scale=1');
}
