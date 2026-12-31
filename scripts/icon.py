from playwright.sync_api import sync_playwright
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge",headless=True)
    p=b.new_page(viewport={"width":512,"height":512})
    p.goto((root/"assets/mark.svg").as_uri())
    p.screenshot(omit_background=True,path=root/"assets/mark.png")
    b.close()
Image.open(root/"assets/mark.png").save(root/"assets/mark.ico",sizes=[(i,i) for i in (16,24,32,48,64,128,256)])
