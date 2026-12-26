head='''<!DOCTYPE html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700;900&display=block" rel="stylesheet">
<style>
*{margin:0;box-sizing:border-box}
body{width:1080px;height:1350px;font-family:"Noto Sans TC",sans-serif;position:relative;overflow:hidden}
.g{background:#21955F;color:#fff}.c{background:#F4F2EE;color:#1d1d1b}
.pill{position:absolute;left:96px;top:110px;background:rgba(255,255,255,.2);border-radius:40px;padding:16px 32px;font-size:34px;font-weight:700}
.big{position:absolute;left:96px;top:250px;font-size:112px;font-weight:900;line-height:1.13}
.sub{position:absolute;left:96px;font-size:40px;font-weight:500;line-height:1.75}
.btn{position:absolute;left:96px;right:96px;top:1030px;height:140px;background:#fff;border-radius:70px;display:flex;align-items:center;justify-content:center;color:#16613f;font-size:52px;font-weight:900}
.foot{position:absolute;left:96px;right:96px;bottom:70px;display:flex;justify-content:space-between;font-size:34px;font-weight:700}
.g .foot{color:rgba(255,255,255,.75)}.c .foot{color:#8a877f}
.num{position:absolute;left:100px;top:110px;font-size:190px;font-weight:900;color:#21955F;line-height:1}
.ttl{position:absolute;left:96px;font-size:80px;font-weight:900}
.cards{position:absolute;left:96px;right:96px;display:flex;flex-direction:column;gap:24px}
.card{background:#fff;border-radius:36px;padding:40px 42px;box-shadow:0 2px 6px rgba(0,0,0,.05)}
.card b{display:block;font-size:44px;font-weight:900}
.card span{display:block;font-size:34px;color:#77736b;margin-top:12px;font-weight:500}
</style></head><body class="%s">%s</body></html>'''
def foot(n,extra=''): return f'<div class="foot"><span>CareCash 家用金{extra}</span><span>{n} / 6</span></div>'
def cards(items,top): return f'<div class="cards" style="top:{top}px">'+''.join(f'<div class="card"><b>{a}</b><span>{b}</span></div>' for a,b in items)+'</div>'
S=[]
S.append(('g','<div class="pill">家裡請看護、幫傭？</div><div class="big">現金發薪<br>也要<br>有紀錄</div><div class="sub" style="top:680px">最常吵到申訴的，往往是薪水<br>一套不容易吵的發薪方式</div><div class="btn">往左滑 →</div>'+foot(1)))
S.append(('c','<div class="ttl" style="top:130px;font-size:76px">最常吵起來的 4 件事</div>'+cards([("日期、金額不固定","幾個月後，雙方記得不一樣"),("扣錢的理由沒寫下來","有沒有扣、扣多少，只用嘴巴講"),("現金給完就結束","沒有明細，也沒有簽收"),("家用金和薪水混在一起","帳對不上，就從薪水扣")],300)+foot(2)))
S.append(('c','<div class="num">1</div><div class="ttl" style="top:345px">固定一天發薪</div>'+cards([("每個月同一天","例如 5 號，遇到假日提前一天"),("第一次發薪一起看","花五分鐘，一項一項講清楚"),("之後每個月都一樣","雙方都不用猜")],483)+foot(3)))
S.append(('c','<div class="num">2</div><div class="ttl" style="top:345px">每次一張明細</div>'+cards([("本薪、休息日出勤、其他給付","一項一項列出來"),("扣了什麼、實領多少","寫清楚，不只用嘴巴講"),("中文加她的母語","一人一份，她也看得懂")],483)+foot(4)))
S.append(('c','<div class="num">3</div><div class="ttl" style="top:345px">雙方都有紀錄</div>'+cards([("現金：當面點清","請她在明細上簽收"),("轉帳：截圖存好","在明細上註明轉帳日期"),("家用金另外算","對不上一起找原因，不從薪水扣")],483)+foot(5)))
S.append(('g','<div class="pill">完整文章＋免費工具</div><div class="big" style="font-size:104px">發薪那天<br>雙方都有紀錄</div><div class="sub" style="top:520px">五種常見原因和做法在文章裡<br>用 CareCash，每次發薪記一筆<br>她按「我收到了」或在手機上簽名</div><div class="btn">carecash.me</div>'+foot(6,'・免費')))
for i,(cls,body) in enumerate(S,1):
    open(f'slide-{i}.html','w').write(head%(cls,body))
