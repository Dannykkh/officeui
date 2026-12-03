# 핵심 프레임에 원본 좌표 격자를 그려 카메라 초점을 정한다(검토용)
import sys
from PIL import Image, ImageDraw
take, out = sys.argv[1], sys.argv[2]
times = [float(x) for x in sys.argv[3:]]
tiles = []
for t in times:
    im = Image.open(f"{take}/frames/{int(round(t*30)):06d}.jpg").convert('RGB')
    d = ImageDraw.Draw(im)
    for x in range(0, 3200, 200):
        d.line([(x,0),(x,1800)], fill=(255,255,0) if x%400==0 else (120,120,0), width=2)
        if x%400==0: d.text((x+6,6), str(x), fill=(255,255,0))
    for y in range(0, 1800, 200):
        d.line([(0,y),(3200,y)], fill=(0,255,255) if y%400==0 else (0,120,120), width=2)
        if y%400==0: d.text((6,y+6), str(y), fill=(0,255,255))
    d.text((1500,30), f"T={t}", fill=(255,80,80))
    tiles.append(im.resize((1280,720)))
W = Image.new('RGB', (2560, 720*((len(tiles)+1)//2)))
for i, im in enumerate(tiles): W.paste(im, ((i%2)*1280, (i//2)*720))
W.save(out, quality=88)
