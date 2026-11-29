#!/usr/bin/env python3
"""Read-only ELF symbol/vermagic comparison; not proof of structural ABI."""
import json,pathlib,subprocess,sys
stock=pathlib.Path(sys.argv[1]); candidate=pathlib.Path(sys.argv[2])
def names(path,undefined=False):
 s=subprocess.check_output(['nm']+(['-u'] if undefined else [])+[str(path)],text=True)
 return {line.split()[-1] for line in s.splitlines() if line.split()}
def exports(path):return {x[len('__ksymtab_'):] for x in names(path) if x.startswith('__ksymtab_')}
report={}
for name,cp in [('iwlwifi',candidate/'iwlwifi.ko'),('iwlmvm',candidate/'mvm/iwlmvm.ko')]:
 sp=stock/('stock-'+name+'.ko')
 report[name]={'addedImports':sorted(names(cp,True)-names(sp,True)), 'removedImports':sorted(names(sp,True)-names(cp,True)), 'addedExports':sorted(exports(cp)-exports(sp)), 'removedExports':sorted(exports(sp)-exports(cp)), 'stockVermagic':subprocess.check_output(['modinfo','-F','vermagic',str(sp)],text=True).strip(),'candidateVermagic':subprocess.check_output(['modinfo','-F','vermagic',str(cp)],text=True).strip()}
report['candidateMvmIwlImportsNotProvidedByCandidateCore']=sorted(x for x in names(candidate/'mvm/iwlmvm.ko',True) if x.startswith('iwl') and x not in exports(candidate/'iwlwifi.ko'))
report['limits']='No CONFIG_MODVERSIONS: symbol equality does not prove structural ABI. This is not a load test. Runtime briefly initializes stock MVM on candidate core before replacing MVM with the same-build candidate; this controlled mixed window is explicit.'
print(json.dumps(report,indent=2))
