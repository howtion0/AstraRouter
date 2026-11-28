export interface ModuleDefinition {name:string;kind:'worker'|'native';description:string;essential:boolean;heapMb?:number;entry?:URL;enabled:boolean;consumes:string[];produces:string[]}
/** Registration is code-owned, never an HTTP shell/entrypoint upload. */
export class ModuleRegistry {
 private modules=new Map<string,ModuleDefinition>();
 register(module:ModuleDefinition){if(!/^[a-z][a-z0-9-]{0,39}$/.test(module.name)||this.modules.has(module.name))throw Error('invalid_module');if(module.kind==='worker'&&(!module.entry||!module.heapMb))throw Error('worker_entry_required');this.modules.set(module.name,{...module,consumes:[...module.consumes],produces:[...module.produces]});}
 definitions(){return [...this.modules.values()].map(x=>({...x,consumes:[...x.consumes],produces:[...x.produces]}));}
 describe(){return this.definitions().map(({entry,...rest})=>rest);}
}
