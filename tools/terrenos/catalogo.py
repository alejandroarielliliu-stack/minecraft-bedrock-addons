"""Identificadores estables del complemento de terreno, en el orden del mapa R06."""
from pathlib import Path
import json

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
BP = ROOT / "packs" / "behavior_pack"
RP = ROOT / "packs" / "resource_pack"
ROWS = """bajio_nacar|Arena de nácar|Pearl sand|sand
bajio_conchilla|Arena de conchilla|Shell sand|sand
bajio_caliza|Caliza de los bajíos|Shoal limestone|stone
bajio_arrecife|Arrecife fósil|Fossil reef|stone
bajio_jade|Caliza con tapiz de jade|Jade-turf limestone|stone
bajio_gruta|Caliza azul de gruta|Blue grotto limestone|stone
bajio_azufre|Basalto con azufre|Sulfur basalt|stone
bosque_limo|Limo dorado|Golden silt|sand
bosque_hojarasca|Limo con hojas de alga|Kelp litter|sand
bosque_arenisca|Arenisca de miel|Honey sandstone|stone
bosque_pizarra|Pizarra olivácea|Olive slate|stone
bosque_rizoma|Lecho de raíces de alga|Kelp root bed|grass
bosque_musgo|Roca con musgo marino|Sea moss rock|grass
bosque_dolomia|Dolomía de galería|Cavern dolomite|stone
meseta_duna|Arena de meseta|Plateau sand|sand
meseta_grava|Gravilla rosada|Rose shingle|gravel
meseta_bermellon|Pradera bermellón|Vermilion meadow|grass
meseta_granate|Pradera granate|Garnet meadow|grass
meseta_estratos|Arenisca estratificada|Banded sandstone|stone
meseta_pilar|Roca de los pilares|Pillar stone|stone
meseta_oxido|Cornisa ferruginosa|Iron-rich shelf|stone
pradera_brote|Brote carmesí|Crimson sprout|grass
pradera_cinta|Cinta escarlata|Scarlet ribbon grass|grass
pradera_pluma|Plumero de las mesetas|Plateau plume|grass"""
CAT = {i:row.split('|') for i,row in enumerate(ROWS.splitlines(),1)}
IDS = {i:'pelagos:'+row[0] for i,row in CAT.items()}
def write(p,v):
    p.parent.mkdir(exist_ok=True,parents=True)
    p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
