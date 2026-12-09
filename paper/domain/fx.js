// Reference rates only: never send ledger data, only the currency and date range.
export async function referenceRate(code,date,{fetcher=fetch,today=new Date(),timeout=8000}={}){
 const local=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
 if(!/^[A-Z]{3}$/.test(code)||code==='CNY'||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('请先选好外币和账单日期');
 const start=new Date(date+'T12:00:00');if(!Number.isFinite(start.getTime())||local(start)!==date)throw Error('账单日期无效');
 if(date>local(today))throw Error('未来日期还没有参考汇率');
 start.setDate(start.getDate()-10);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{
  const response=await fetcher(`https://api.frankfurter.dev/v2/rates?from=${local(start)}&to=${date}&base=${code.toLowerCase()}&quotes=cny`,{signal:controller.signal});
  if(!response.ok)throw Error('汇率服务暂不可用');
  const data=await response.json(),rates=Array.isArray(data)?data:[];
  const match=rates.filter(r=>r.base===code&&r.quote==='CNY'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&r.date>=local(start)&&r.date<=date&&Number.isFinite(Number(r.rate))&&Number(r.rate)>0).sort((a,b)=>b.date.localeCompare(a.date))[0];
  if(!match)throw Error('该币种或日期暂无人民币参考汇率');
  return {rate:Number(match.rate),date:match.date,source:'Frankfurter',quote:'CNY'};
 }catch(e){if(e.name==='AbortError')throw Error('查询超时');throw e}finally{clearTimeout(timer)}
}
