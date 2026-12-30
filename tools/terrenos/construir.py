"""Actualiza los materiales de terreno en los dos packs existentes de Pelagos."""
from catalogo import *
from pintar import generate,paint
import numpy as np

def make_plant():
    # Una cara UV por plano. alpha_test dibuja cada plano por ambos lados.
    bones=[{'name':'root','pivot':[0,0,0]}]
    for k,r in enumerate([45,-45]):
        bones.append({'name':'blade'+str(k),'parent':'root','pivot':[0,0,0],'rotation':[0,r,0],
                      'cubes':[{'origin':[-8,0,0],'size':[16,16,0],
                                'uv':{'north':{'uv':[0,0],'uv_size':[16,16]}}}]})
    d={'identifier':'geometry.pelagos.pradera','texture_width':16,'texture_height':16,'visible_bounds_width':2,'visible_bounds_height':2,'visible_bounds_offset':[0,.5,0]}
    write(RP/'models/blocks/pradera.geo.json',{'format_version':'1.12.0','minecraft:geometry':[{'description':d,'bones':bones}]})
def block(i,keys):
    name,es,en,sound=CAT[i]
    plant=i>=22
    def surface(k):
        d={'texture':keys[k],'render_method':'alpha_test' if plant else 'opaque'}
        if plant:d['face_dimming']=False
        return d
    faces={'*':surface('side')}
    if not plant:
        faces.update(up=surface('top'),down=surface('bottom'))
    solid=sound=='stone'
    desc={'identifier':IDS[i],'menu_category':{'category':'nature'}}
    data={'minecraft:display_name':'tile.'+IDS[i]+'.name',
          'minecraft:geometry':'geometry.pelagos.pradera' if plant else 'minecraft:geometry.full_block',
          'minecraft:material_instances':faces,
          'minecraft:light_dampening':0 if plant else 15,
          'minecraft:destructible_by_mining':{'seconds_to_destroy':.1 if plant else 1.55 if solid else .55},
          'minecraft:destructible_by_explosion':{'explosion_resistance':.2 if plant else 6 if solid else .65}}
    if plant:
        data['minecraft:collision_box']=False
        data['minecraft:selection_box']={'origin':[-6,0,-6],'size':[12,[7,11,15][i-22],12]}
        data['minecraft:liquid_detection']={'detection_rules':[{'liquid_type':'water','can_contain_liquid':True,'on_liquid_touches':'no_reaction'}]}
        data['minecraft:placement_filter']={'conditions':[{'allowed_faces':['up']}]}
    else:
        data['minecraft:collision_box']=True
        data['minecraft:selection_box']=True
    c=np.median(paint(i,'top',0).reshape(-1,3),axis=0).astype('u1') if not plant else np.array([181,49,53],dtype='u1')
    data['minecraft:map_color']='#'+c.tobytes().hex().upper()
    write(BP/'blocks'/(name+'.json'),{'format_version':'1.21.120','minecraft:block':{'description':desc,'components':data}})
def build():
    keys=generate()
    make_plant()
    defs=json.loads((RP/'blocks.json').read_text(encoding='utf8'))
    for i,ident in IDS.items():
        block(i,keys[i])
        defs[ident]={'sound':CAT[i][3]}
    write(RP/'blocks.json',defs)
    for lang in ('en_US','es_ES','es_MX'):
        path=RP/'texts'/(lang+'.lang')
        new={'tile.'+ident+'.name':CAT[i][2 if lang=='en_US' else 1] for i,ident in IDS.items()}
        lines=path.read_text(encoding='utf8').splitlines()
        updated=[line for line in lines if line.partition('=')[0] not in new]
        updated.extend(f'{k}={v}' for k,v in new.items())
        path.write_text('\n'.join(updated)+'\n',encoding='utf8')
if __name__=='__main__':build()
