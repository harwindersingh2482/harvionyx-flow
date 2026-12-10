// Only natural completion of the armed reply can open a follow-up microphone.
function createFollowUp(start) {
  let armed=false, timer=null;
  function cancel(){armed=false;clearTimeout(timer);timer=null;}
  function arm(){cancel();armed=true;}
  function ended(reason){
    const listen=armed && reason==='finished';
    cancel();
    if(listen)timer=setTimeout(()=>{timer=null;start();},400);
  }
  return {arm,cancel,ended};
}
module.exports={createFollowUp};
