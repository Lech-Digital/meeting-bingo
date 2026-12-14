import json, subprocess, sys, urllib.request, urllib.error
PKG="com.adziusmaster.meetingbingo"
B=f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PKG}"
T=subprocess.run([__import__('os').path.expanduser("~/dev/tools/bin/play-token"), __import__('os').path.expanduser("~/dev/secrets/play-publisher.json")],capture_output=True,text=True,check=True).stdout.strip()
def call(m,u,body=None):
    r=urllib.request.Request(u,data=json.dumps(body).encode() if body is not None else None,method=m,headers={"Authorization":"Bearer "+T,"Content-Type":"application/json"})
    try:
        with urllib.request.urlopen(r) as x: raw=x.read(); return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e: print(m,u.split('?')[0],e.code,e.read().decode()[:1500]); sys.exit(1)
mode=sys.argv[1]
if mode=="create":
    conv=call("POST",f"{B}/pricing:convertRegionPrices",{"price":{"currencyCode":"EUR","units":"1","nanos":650000000}})
    regions=[{"regionCode":k,"price":({"currencyCode":"EUR","units":"1","nanos":990000000} if v["price"]["currencyCode"]=="EUR" else v["price"]),"availability":"AVAILABLE"} for k,v in conv["convertedRegionPrices"].items()]
    show={r["regionCode"]:r["price"] for r in regions if r["regionCode"] in ("NL","PL","GB","US","SE","CH")}; print(show); print(conv["convertedOtherRegionsPrice"])
    if len(sys.argv)>2 and sys.argv[2]=="dry": sys.exit()
    print("regions",len(regions), "NL:",conv["convertedRegionPrices"].get("NL",{}).get("price"))
    en="Unlock Sunset, Ocean, Midnight Rose and Arctic card themes right away. Cosmetic only: every theme also unlocks for free as you win games."
    body={"packageName":PKG,"productId":"themes_all",
      "listings":[{"languageCode":"en-GB","title":"Premium card themes","description":en},
                  {"languageCode":"en-US","title":"Premium card themes","description":en},
                  {"languageCode":"pl-PL","title":"Motywy premium kart","description":"Odblokuj od razu motywy kart Sunset, Ocean, Midnight Rose i Arctic. Tylko wygląd: każdy motyw odblokujesz też za darmo, wygrywając gry."}],
      "purchaseOptions":[{"purchaseOptionId":"buy","buyOption":{"legacyCompatible":True,"multiQuantityEnabled":False},
         "regionalPricingAndAvailabilityConfigs":regions,
         "newRegionsConfig":{"usdPrice":conv["convertedOtherRegionsPrice"]["usdPrice"],"eurPrice":conv["convertedOtherRegionsPrice"]["eurPrice"],"availability":"AVAILABLE"}}]}
    skip=set(sys.argv[2].split(",")) if len(sys.argv)>2 and sys.argv[2]!="dry" else set()
    body["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"]=[r for r in regions if r["regionCode"] not in skip]
    print(json.dumps(call("PATCH",f"{B}/oneTimeProducts/themes_all?allowMissing=true&regionsVersion.version=2026/01&updateMask=listings,purchaseOptions",body))[:600])
elif mode=="activate":
    print(json.dumps(call("POST",f"{B}/oneTimeProducts/themes_all/purchaseOptions:batchUpdateStates",{"requests":[{"activatePurchaseOptionRequest":{"packageName":PKG,"productId":"themes_all","purchaseOptionId":"buy"}}]}))[:800])
elif mode=="get":
    p=call("GET",f"{B}/oneTimeProducts/themes_all")
    for o in p.get("purchaseOptions",[]): print(o["purchaseOptionId"],o.get("state"),o.get("buyOption"),[r for r in o["regionalPricingAndAvailabilityConfigs"] if r["regionCode"] in("NL","PL","US","GB")])
    print([ (l["languageCode"],l["title"]) for l in p["listings"]])
