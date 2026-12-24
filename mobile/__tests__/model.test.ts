import 'react-native-url-polyfill/auto';
import {dateKey,eventOnDay,eventUpcomingInMonth,initialValues,monthDays,optimisticItem,routeForPath,serverAddress,fieldErrors} from '../src/model';

test('server selection accepts HTTPS and emulator loopback but rejects credential and insecure remote origins',()=>{
 expect(serverAddress(' https://famora.example/path ')).toBe('https://famora.example');
 expect(serverAddress('http://10.0.2.2:3100')).toBe('http://10.0.2.2:3100');
 for(const origin of ['http://family.example','https://user:password@family.example','https://family.example?token=private','javascript:alert(1)'])expect(()=>serverAddress(origin)).toThrow();
});
test('forms preserve explicit false values and validate required inputs and upload bounds',()=>{
 const fields=[{name:'title',label:'Title',required:true},{name:'shared',label:'Shared',type:'checkbox'},{name:'status',label:'Status',options:['TODO','DONE']}];
 expect(initialValues(fields,{title:'Shopping',shared:false})).toEqual({title:'Shopping',shared:false,status:'TODO'});
 expect(fieldErrors(fields,{title:'',status:'OTHER'},{ })).toEqual({title:'This field is required.',status:'Choose one of the options.'});
 expect(fieldErrors([{name:'servings',label:'Servings',type:'number'}],{servings:'four'},{ })).toEqual({servings:'Enter a number.'});
 expect(fieldErrors([{name:'servings',label:'Servings',type:'number'}],{servings:''},{ })).toEqual({});
 expect(fieldErrors([{name:'file',label:'File',type:'file',required:true}],{},{})).toEqual({file:'Choose a file.'});
 expect(fieldErrors([{name:'file',label:'File',type:'file',required:true}],{}, {},true)).toEqual({});
 expect(fieldErrors([{name:'file',label:'File',type:'file'}],{},{file:{uri:'content://file',name:'photo.png',type:'image/png',size:5*1024*1024}}).file).toContain('4 MB');
});
test('optimistic changes preserve attachments and show edits immediately while awaiting persistence',()=>{
 const previous={id:'task',title:'Old',body:'Before',url:'https://signed.example/file',values:{title:'Old'}};
 expect(optimisticItem({title:'New',description:'After',status:'DONE'},'task',previous)).toEqual(expect.objectContaining({id:'task',title:'New',body:'After',pending:true,url:previous.url}));
 expect(previous.title).toBe('Old');
});
test('calendar grid is stable across leap years and month boundaries',()=>{
 const dates=monthDays(2024,1);expect(dates).toHaveLength(42);expect(dates[0].getDay()).toBe(1);expect(dates.filter(date=>date.getMonth()===1)).toHaveLength(29);expect(new Set(dates.map(dateKey)).size).toBe(42);
});
test('notification links map to native routes without opening a web view',()=>{
 expect(routeForPath('/notebook/personal')).toEqual({name:'workspace',kind:'personal'});
 expect(routeForPath('/dms?conversation=abc')).toEqual({name:'dms',id:'abc'});
 expect(routeForPath('/dms?conversation=abc&message=m1')).toEqual({name:'dms',id:'abc',message:'m1'});
 expect(routeForPath('/chat?message=m1')).toEqual({name:'chat',message:'m1'});
 expect(routeForPath('/tasks?item=t1')).toEqual({name:'workspace',kind:'tasks',id:'t1'});
 expect(routeForPath('/agenda?event=e1')).toEqual({name:'event',id:'e1'});
 expect(routeForPath('/agenda')).toEqual({name:'agenda'});
 expect(routeForPath('/shared')).toEqual({name:'shared'});
 expect(routeForPath('/shared/deleted')).toEqual({name:'shared-deleted'});
 expect(routeForPath('/shared/abc-1')).toEqual({name:'shared-post',id:'abc-1'});
 expect(routeForPath('/shared/abc/other')).toBeNull();
 expect(routeForPath('/games')).toEqual({name:'games'});
 expect(routeForPath('/games/table/0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual({name:'game-table',id:'0f8fad5b-d9cb-469f-a165-70867728950e'});
 expect(routeForPath('/games/table/../admin')).toBeNull();
 expect(routeForPath('/unknown')).toBeNull();
});
test('events cover each day they touch, and end before midnight belongs to the day before',()=>{
 const at=(day:number,hour=0)=>new Date(2026,11,day,hour).toISOString();
 const trip={startAt:at(9,18),endAt:at(12)};
 expect(['2026-12-08','2026-12-09','2026-12-11','2026-12-12'].map(key=>eventOnDay(trip,key))).toEqual([false,true,true,false]);
});
test('upcoming events leave out the past and the neighboring months',()=>{
 const at=(month:number,day:number,hour=0)=>new Date(2026,month,day,hour).toISOString();
 const month=new Date(2026,11,1),now=new Date(2026,11,15,12);
 const upcoming=(startAt:string,endAt:string,allDay=false)=>eventUpcomingInMonth({startAt,endAt,allDay},month,now);
 expect(upcoming(at(11,14,10),at(11,14,11))).toBe(false);
 expect(upcoming(at(11,15,11),at(11,15,13))).toBe(true);
 expect(upcoming(at(11,15,8),at(11,15,9),true)).toBe(true);
 expect(upcoming(at(11,14,8),at(11,14,9),true)).toBe(false);
 expect(upcoming(at(11,31,20),at(12,2,9))).toBe(true);
 expect(upcoming(at(12,1),at(12,1,2))).toBe(false);
 expect(eventUpcomingInMonth({startAt:at(11,20),endAt:at(11,21)},new Date(2027,0,1),now)).toBe(false);
});
