# python3 add_texts.py <file.json>, from openblocks/packages/scratch-gui: adds texts (json: id -> [de, es, ja, ko, zh-cn, zh-tw]) to the six locale files, sorted, without touching other lines
import json,re,sys
T=json.load(open(sys.argv[1],encoding='utf8'))
d='src/lib/makerblocks-l10n/locales/'
for n,loc in enumerate(('de','es','ja','ko','zh-cn','zh-tw')):
    L=open(d+loc+'.json',encoding='utf8').read().split('\n')
    for k in sorted(T):
        v=T[k][n]; at=next((i for i,l in enumerate(L) if l.strip().startswith(json.dumps(k)+':')),None)
        if at is not None:
            ind=re.match(r'\s*',L[at]).group(0); L[at]=f'{ind}{json.dumps(k)}: {json.dumps(v,ensure_ascii=False)}'+(',' if L[at].rstrip().endswith(',') else ''); continue
        keyed=[(i,re.match(r'\s*"(gui\.[^"]+)": ',l)) for i,l in enumerate(L)]
        keyed=[(i,m.group(1)) for i,m in keyed if m]
        pre='.'.join(k.split('.')[:2])+'.'
        own=[(i,x) for i,x in keyed if x.startswith(pre)]
        # the first of its group goes before the others
        prev=max((i for i,x in own if x.lower()<k.lower()),default=min(i for i,_ in own)-1)
        ind=re.match(r'\s*',L[prev]).group(0)
        last=not L[prev].rstrip().endswith(',')
        if last: L[prev]+=','
        L.insert(prev+1,f'{ind}{json.dumps(k)}: {json.dumps(v,ensure_ascii=False)}'+('' if last else ','))
    s='\n'.join(L); json.loads(s); open(d+loc+'.json','w',encoding='utf8').write(s)
