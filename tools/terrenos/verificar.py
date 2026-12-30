"""Comprueba las referencias de las caras y las variantes del atlas de Pelagos."""
from catalogo import *
from PIL import Image

def get(p):return json.loads(p.read_text('utf-8-sig'))
def check():
    bp=get(BP/'manifest.json');rp=get(RP/'manifest.json')
    assert {k:rp['header'][k] for k in ('uuid','version')} in bp['dependencies']
    atlas=get(RP/'textures/terrain_texture.json')['texture_data']
    geo=get(RP/'models/blocks/pradera.geo.json')['minecraft:geometry'][0]
    geometry=geo['description']['identifier']
    catalog=get(RP/'blocks.json')
    langs=[(RP/'texts'/(k+'.lang')).read_text('utf-8').splitlines() for k in get(RP/'texts/languages.json')]
    defined=set();assets=set();used=set()
    for i,identifier in IDS.items():
        key=CAT[i][0]
        b=get(BP/'blocks'/(key+'.json'))['minecraft:block']
        assert b['description']['identifier']==identifier and identifier in catalog
        assert identifier not in defined
        defined.add(identifier)
        c=b['components']
        for lang in langs:assert sum(s.startswith(c['minecraft:display_name']+'=') for s in lang)==1
        faces=c['minecraft:material_instances']
        if i>=22:
            assert c['minecraft:geometry']==geometry and c['minecraft:collision_box']==False
            rule=c['minecraft:liquid_detection']['detection_rules'][0]
            assert rule['liquid_type']=='water' and rule['can_contain_liquid'] and rule['on_liquid_touches']=='no_reaction'
        else:
            assert c['minecraft:geometry']=='minecraft:geometry.full_block' and c['minecraft:collision_box']
            assert set(faces)=={'*','up','down'}
        for f in faces.values():
            assert f['render_method']==('alpha_test' if i>=22 else 'opaque')
            alias=f['texture'];t=atlas[alias]['textures'];used.add(alias)
            if isinstance(t,str):variants=[t]
            else:
                assert len(t['variations'])==3 and all(v['weight']>0 for v in t['variations'])
                variants=[v['path'] for v in t['variations']]
            for path in variants:
                p=RP/(path+'.png')
                im=Image.open(p);im.load()
                assert im.size==(32,32)
                if i>=22:
                    assert im.mode=='RGBA' and {v for n,v in im.getchannel('A').getcolors()}=={0,255}
                    assert im.getchannel('A').getbbox()[3]==32
                else:assert im.mode=='RGB'
                assets.add(p)
    assert assets==set((RP/'textures/blocks/pelagos').rglob('*.png'))
    assert used=={k for k in atlas if k.startswith('pt_')} and len(used)==50 and len(assets)==140
    assert len(defined)==24
    return dict(bloques=len(defined),entradas_atlas=len(used),texturas=len(assets),idiomas=len(langs))
if __name__=='__main__':print(check())
