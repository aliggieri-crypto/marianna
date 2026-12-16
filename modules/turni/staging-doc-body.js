'use strict';
// A native Google Doc starts with a structural sectionBreak, endIndex 1.
// Ignore only that leading empty structural marker, never later breaks,
// tables, or unsupported text-bearing elements.
function plainParagraphs(content){
 if(!Array.isArray(content))return content;
 const first=content[0];
 if(first&&first.endIndex===1&&(first.startIndex===undefined||first.startIndex===0)&&first.sectionBreak&&typeof first.sectionBreak==='object'&&Object.keys(first).every(k=>['startIndex','endIndex','sectionBreak'].includes(k)))return content.slice(1);
 return content;
}
module.exports={plainParagraphs};
