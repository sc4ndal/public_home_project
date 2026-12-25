#include <cmath>
// 모든 덱의 턴당 기대 점수와 꽝 확률을 계산해 site/js/decks.js 를 만든다 (CPU 2개에서 25분쯤, extra 는 17분쯤).
//   g++ -O3 -march=native -ffast-math -fopenmp tools/decks.cpp -o /tmp/decks && /tmp/decks > site/js/decks.js
//   /tmp/decks extra > site/js/extra.js
// 방법: 누적 점수(50점 간격, 사이는 선형 보간)와 남은 주사위, 노랑의 상태마다 가능한 모든 굴림을 세어
// "멈추기"와 "더 굴리기" 중 기대 점수가 큰 쪽을 고르는 동적 계획법.
// 초록은 2개까지, 흑요석은 2개 한 세트로만 넣는다.
// 6개가 모두 득점하면 6개를 다시 굴린다(콤보). 득점이 없으면 그 턴 0점. 기본 점수 % 보너스는 서로 더한다.
// 하양은 효과 없이 각 숫자 1/6.
#include <bits/stdc++.h>
using namespace std;
// 주사위 번호. 새 주사위를 더할 때는 여기, init() 의 확률, gains() 의 효과, main() 의 K 를 함께 고친다
const char*N[]={"민트","노랑","초록","흑단목","주철II","로즈II","밤하늘","인디고","하양","흑요석","주황","흑금색","연두","월계관","비취","자수정","성흔","청금색","비취I","연보라","자수정I","용암","마노","석회암"};
double P[24][7];
// 장비: 싱글 1·5 기본 점수 추가, 스트레이트·(쓰리 페어, 쿼드 이상) 기본 점수 비율 추가, 결정체 배열
struct Gear{float one=0,five=0,straight=0,kind=0;bool crystal=false,key=false;int resound=1,bedrock=1;}gear;
// 영약의 휘장 Lv.2: ELIXIR 는 이번 턴의 영약 숫자(0 = 없음), LEFT 는 남은 발동 횟수. 주사위 1개를 1회로 센다
int ELIXIR=0,JX=0;thread_local int LEFT=0;
// 점수 칸의 간격 G 는 가장 작은 득점보다 크면 안 된다 (아직 계산하지 않은 칸을 읽게 된다)
int G=50,T=200,AMBER=0,SCOUT=0,ODD=0;float TUBE=0,COOK=0; // 곤충 호박석, 자율 메카스카우트, 악몽 튜브, 요리 에코. ODD=1 이면 crystal 이 프리즘 파편(모두 홀수)
struct Opt{short s;float g;bool even;};
struct Ctx{int d[6];int lv,ag,lm,xa,xb,ka,qa,qb,si,zi,ta,tb,ja,la,oa,ob,oi,bi,yi,eb,in,ir,ro,ni;};
// 울림의 휘장: 페어로 득점할 수 있고 쿼드 이상과 쓰리 페어는 무효
// 군무의 휘장: 스트레이트가 3개부터 득점. 쿼드 이상과 쓰리 페어는 무효
// 불꽃의 휘장: FLARE. OPP 는 상대 턴마다 받는 고열 에너지 (상대가 4번 던진다고 봄)
bool ENS=false,FLARE=false,TRI=true;int OPP=2;float CANDY=0,SHIP=0,SHELL=0,MINI=1;thread_local bool BLAZE=false;
bool resound=false;int PAIR[7]={0,350,100,120,150,200,250}; // 게임의 득점 규칙 화면 값
int combo(const int*v,int m){int c[7]={0},n=0;for(int i=0;i<6;i++)if(m>>i&1)c[v[i]]++,n++;
 if(n==1)return c[1]?100:c[5]?50:0;
 if(resound){if(n==2)for(int k=1;k<7;k++)if(c[k]==2)return PAIR[k];if(n==4)return 0;for(int k=1;k<7;k++)if(n>=4&&c[k]==n)return 0;}
 if(ENS){if(n==3&&TRI)for(int k=1;k<7;k++)if(c[k]==3)return k==1?1000:k*100;int run=0,best=0;for(int k=1;k<7;k++){if(c[k]>1)return 0;run=c[k]?run+1:0;best=max(best,run);}static const int ST[7]={0,0,0,600,750,900,1250};return best==n?ST[n]:0;}
 for(int k=1;k<7;k++)if(c[k]==n&&n>=3){int b=k==1?1000:k*100;return b<<(n-3);}
 if(n==5){bool a=1,b=1;for(int k=1;k<=5;k++){a&=c[k]==1;b&=c[k+1]==1;}return a?500:b?750:0;}
 if(n==6){bool a=1;for(int k=1;k<7;k++)a&=c[k]==1;if(a)return 1500;int p=0;for(int k=1;k<7;k++)p+=c[k]==2;if(p==3&&!resound)return 1000;}
 return 0;}
// 굴림을 7진수로 적은 번호마다 조합 점수를 미리 구해 둔다 (0 = 고르지 않은 칸)
int POW7[6];vector<short>COMBO;
void prepare(){for(int i=0,p=1;i<6;i++,p*=7)POW7[i]=p;COMBO.resize(117649);for(int c=0;c<117649;c++){int v[6],m=0;for(int i=0,q=c;i<6;i++,q/=7){v[i]=q%7;if(v[i])m|=1<<i;}COMBO[c]=m?combo(v,m):0;}}
void gains0(const Ctx&x,const int*v,int R,float*out){ // out[고른 칸] = 점수, 득점이 아니면 -1
 int id[64];id[0]=0;int cm[63],n=0;float base[63],bon[63];
 for(int m=1;m<64;m++){int i=__builtin_ctz(m);id[m]=id[m&(m-1)]+POW7[i]*v[i];out[m]=-1;if(m&~R)continue;int raw=COMBO[id[m]];bool drop=!raw&&LEFT>0&&(m&(m-1))==0&&v[__builtin_ctz(m)]==ELIXIR;if(!raw&&!drop)continue;
  int c=__builtin_popcount(m);bool has=0,same=1;int f=v[i];for(int k=0;k<6;k++)if(m>>k&1){has|=v[k]==1||v[k]==5;same&=v[k]==f;}
  bool single=c==1,pair=c==2,kind=c>=3&&same,tp=c==6&&raw==1000&&!same,str=!kind&&!tp&&!single&&!pair;bool group=pair||tp||(kind&&c>=4);
  float b=raw,e=0;if(single&&!drop)b+=raw==100?gear.one:gear.five;
  if(gear.bedrock>=2&&c>=4)e+=b*.2;if(gear.resound==3&&pair)e+=0;
  if(ENS&&str)e+=b*.2;
  if(x.ir>=0&&m>>x.ir&1&&group)e+=50;
  if(x.ro>=0&&m>>x.ro&1&&(single||str))e+=50;
  if(x.ni>=0&&m>>x.ni&1&&!has)e+=100;
  e+=b*(str?gear.straight:group?gear.kind:0);cm[n]=m;base[n]=b;bon[n++]=e;}
 if(!n)return;
 const float X=resound&&gear.resound>=2?.1f:0;float b0[64],b1[64],p0[64][3],p1[64][3];for(auto&q:p0)q[0]=q[1]=q[2]=-1;for(auto&q:p1)q[0]=q[1]=q[2]=-1;p0[0][0]=p1[0][0]=0;b0[0]=b1[0]=0;for(int m=1;m<64;m++)b0[m]=b1[m]=-1;
 for(int m=1;m<64;m++){if(m&~R)continue;int low=m&-m;for(int a=0;a<n;a++){int s=cm[a];if(s&~m||!(s&low)||b0[m^s]<0)continue;
   b0[m]=max(b0[m],base[a]+bon[a]+b0[m^s]);b1[m]=max(b1[m],base[a]*1.1f+bon[a]+b1[m^s]);if(X>0){int P2=__builtin_popcount(s)==2;float z=P2*X*base[a]+bon[a];for(int q=0;q<3;q++)if(p0[m^s][q]>=0){int t=min(2,q+P2);p0[m][t]=max(p0[m][t],p0[m^s][q]+base[a]+z);p1[m][t]=max(p1[m][t],p1[m^s][q]+base[a]*1.1f+z);}}}if(X>0){b0[m]=b0[m]<0?-1:b0[m];}
  bool odd=__builtin_popcount(m)&1;bool q=(x.eb>=0&&m>>x.eb&1&&!odd)||(x.in>=0&&m>>x.in&1&&odd);out[m]=q?max(b1[m],p1[m][2]):max(b0[m],p0[m][2]);if(out[m]>=0&&x.la>=0&&m>>x.la&1&&v[x.la]!=1&&v[x.la]!=5)out[m]+=100;if(out[m]>=0&&x.ja>=0&&m>>x.ja&1&&v[x.ja]==5)out[m]+=50+JX;if(out[m]>=0&&x.ka>=0&&m>>x.ka&1&&(v[x.ka]==5||v[x.ka]==1))out[m]+=50+JX;if(out[m]>=0&&x.zi>=0&&m>>x.zi&1)out[m]+=v[x.zi]*(LEFT>0&&v[x.zi]==ELIXIR?12:6);if(out[m]>=0&&x.lv>=0&&m>>x.lv&1)out[m]+=BLAZE?200:75;}
 if(BLAZE||CANDY||SHIP||MINI!=1){int sum=0;for(int i=0;i<6;i++)if(R>>i&1)sum+=v[i];float a=CANDY+(__builtin_popcount(R)==1?SHIP:0)+(BLAZE?sum*20+(R!=63?SHELL:0):0);for(int m=1;m<64;m++)if(out[m]>=0)out[m]=(out[m]+a)*MINI*(BLAZE?1.2f:1)+(BLAZE&&x.ag>=0&&m>>x.ag&1?20*v[x.ag]:0);}
}
void gains(const Ctx&x,const int*v,int R,float*out){gains0(x,v,R,out);if(!LEFT)return;float o[64];int k=LEFT;LEFT=0;gains0(x,v,R,o);LEFT=k;for(int m=1;m<64;m++){int c=0;for(int i=0;i<6;i++)c+=m>>i&1&&v[i]==ELIXIR;if(c>k)out[m]=o[m];}}
struct Hash{size_t operator()(const vector<tuple<short,float,bool>>&o)const{size_t h=1469598103934665603ULL;for(auto&q:o){h=(h^(unsigned short)get<0>(q))*1099511628211ULL;h=(h^(size_t)(get<1>(q)*8+get<2>(q)))*1099511628211ULL;h^=h>>29;}return h;}};
struct Sol{Ctx x;vector<float>V,B;double ev,bust;};
Sol solve(vector<int>D,bool wantB=true){Sol S;Ctx&x=S.x;x.lv=x.ag=x.lm=x.xa=x.xb=x.ka=x.qa=x.qb=x.si=x.zi=x.ta=x.tb=x.ja=x.la=x.oa=x.ob=x.oi=x.bi=x.yi=x.eb=x.in=x.ir=x.ro=x.ni=-1;for(int i=0;i<6;i++){x.d[i]=D[i];if(D[i]==1)x.yi=i;if(D[i]==3)x.eb=i;if(D[i]==4)x.ir=i;if(D[i]==5)x.ro=i;if(D[i]==6)x.ni=i;if(D[i]==7)x.in=i;if(D[i]==13)x.la=i;if(D[i]==14)x.ja=i;if(D[i]==16)x.si=i;if(D[i]==18)x.ka=i;if(D[i]==21)x.lv=i;if(D[i]==22)x.ag=i;if(D[i]==23)x.lm=i;if(D[i]==20)(x.xa<0?x.xa:x.xb)=i;if(D[i]==19)(x.qa<0?x.qa:x.qb)=i;if(D[i]==17)x.zi=i;if(D[i]==15)(x.ta<0?x.ta:x.tb)=i;if(D[i]==10)x.oi=i;if(D[i]==11)x.bi=i;if(D[i]==9)(x.oa<0?x.oa:x.ob)=i;}
 // 같은 종류의 주사위는 앞 칸부터 남은 것으로 본다 (같은 상태를 한 번만 계산)
 int canon[64];for(int R=0;R<64;R++){int c=0;for(int i=0;i<6;i++){bool first=1;for(int k=0;k<i;k++)first&=D[k]!=D[i];if(!first)continue;int n=0;for(int k=i;k<6;k++)n+=D[k]==D[i]&&R>>k&1;for(int k=i;k<6&&n;k++)if(D[k]==D[i])c|=1<<k,n--;}canon[R]=c;}
 struct L{int s;vector<pair<float,vector<Opt>>>o;float pb;};vector<L>Ls;
 // 상태 y: 노랑이나 주황의 지난 숫자 (0 = 아직 안 던짐, 7 = 노랑 효과를 썼거나 해당 없음). 노랑과 주황은 함께 넣을 수 없다.
 // 상태 f: 흑금색의 복사가 살아 있으면 1 (콤보가 나면 0)
 const int y0=x.yi<0&&x.oi<0?7:0,y1=x.oi>=0?7:8,NB=x.bi>=0||x.si>=0||(x.la>=0&&ELIXIR)?2:1,NF=NB*(ELIXIR?4:1);
 vector<L>L0;for(int bl=0;bl<=FLARE;bl++){BLAZE=bl;for(int ff=0;ff<NF;ff++)for(int R=1;R<64;R++)if(canon[R]==R)for(int y=y0;y<y1;y++){
  bool yin=x.yi>=0&&R>>x.yi&1;if(y==0&&R!=63)continue;
  L l;const int f=ff%NB,left=ff/NB;LEFT=left;l.s=ff*512+R*8+y;l.pb=0;unordered_map<vector<tuple<short,float,bool>>,double,Hash>mp;
  int v[6]={0};function<void(int,double)>rec=[&](int i,double p){if(i==6){float g[64];gains(x,v,R,g);float wg[64];int wn[64];bool wild=x.si>=0&&f&&(R>>x.si&1)&&v[x.si]==1;if(wild){for(auto&q:wg)q=-1;for(int w=2;w<7;w++){float h[64];v[x.si]=w;gains(x,v,R,h);for(int m=1;m<64;m++)if(m>>x.si&1&&h[m]>wg[m])wg[m]=h[m],wn[m]=w;}v[x.si]=1;}int ny=y;if(yin)ny=(y==0)?v[x.yi]:7;if(x.oi>=0&&R>>x.oi&1)ny=v[x.oi];
    vector<tuple<short,float,bool>>o;for(int use=0;use<=wild;use++)for(int m=1;m<64;m++)if((use?wg[m]:g[m])>=0){if(use)g[m]=wg[m],v[x.si]=wn[m];int r=R^m;int yy=ny;short s;int hit=0;if(left)for(int i=0;i<6;i++)hit+=m>>i&1&&v[i]==ELIXIR;hit=min(hit,left);s=((left-hit)*NB+(x.si>=0?f&&!use:r?f:0))*512+canon[r?r:63]*8+yy;bool ev=gear.crystal;for(int i=0;i<6;i++)if(m>>i&1&&v[i]%2!=ODD)ev=false;if(gear.key)ev=__builtin_popcount(m)>2;if(FLARE&&!BLAZE)ev=(x.lv>=0&&m>>x.lv&1)||(x.lm>=0&&m>>x.lm&1);if(use)v[x.si]=1;o.push_back({s,g[m],ev});}
    if(o.size()>1){sort(o.begin(),o.end(),[](auto&a,auto&b){return get<0>(a)!=get<0>(b)?get<0>(a)<get<0>(b):get<2>(a)!=get<2>(b)?get<2>(a)<get<2>(b):get<1>(a)>get<1>(b);});o.erase(unique(o.begin(),o.end(),[](auto&a,auto&b){return get<0>(a)==get<0>(b)&&get<2>(a)==get<2>(b);}),o.end());}
    if(o.empty())l.pb+=p;else mp[o]+=p;return;}
   if(!(R>>i&1)){v[i]=0;rec(i+1,p);return;}
   if(i==x.yi&&y>=1&&y<=6){v[i]=y;rec(i+1,p);return;}
   if(i==x.oi&&y>0){for(int k=1;k<7;k++)if(k!=y){v[i]=k;rec(i+1,p/5);}return;}
   if(i==x.la&&ELIXIR&&f){v[i]=ELIXIR;rec(i+1,p);return;}
   // 흑금색(마지막 칸)은 함께 던진 다른 주사위 하나의 숫자를 따라간다. 혼자 던지면 따라갈 것이 없어 각 1/6 로 본다
   if(i==x.bi&&f&&R!=1<<i){int n=__builtin_popcount(R)-1;for(int k=1;k<7;k++){int c=0;for(int q=0;q<i;q++)c+=v[q]==k;if(c){v[i]=k;rec(i+1,p*c/n);}}return;}
   // 자수정 I 2개: 절반은 바로 옆 숫자 (1과 6은 옆 숫자가 하나뿐)
   if(i==x.xb&&(R>>x.xa&1)){int a=v[x.xa],n=(a>1)+(a<6);for(int k=1;k<7;k++){v[i]=k;rec(i+1,p*(1/12.+(abs(k-a)==1?.5/n:0)));}return;}
   // 연보라 2개를 함께 던지면 합이 반드시 7
   if(i==x.qb&&(R>>x.qa&1)){v[i]=7-v[x.qa];rec(i+1,p);return;}
   // 자수정 2개를 함께 던지면 반드시 다른 숫자
   if(i==x.tb&&(R>>x.ta&1)){for(int k=1;k<7;k++)if(k!=v[x.ta]){v[i]=k;rec(i+1,p/5);}return;}
   // 흑요석 2개를 함께 던지면 50%는 같은 숫자, 나머지 50%는 따로 던진 결과
   bool pair=i==x.ob&&(R>>x.oa&1);int w=pair?v[x.oa]:0;
   for(int k=1;k<7;k++){v[i]=k;rec(i+1,p*(pair?.5*P[x.d[i]][k]+(k==w?.5:0):P[x.d[i]][k]));}};
  rec(0,1);for(auto&e:mp){vector<Opt>o;for(auto&q:e.first)o.push_back({get<0>(q),get<1>(q),get<2>(q)});l.o.push_back({(float)e.second,o});}Ls.push_back(move(l));}if(FLARE&&!bl){L0=move(Ls);Ls.clear();}}BLAZE=false;
 if(FLARE){const int H=T+520,NS=512*NB,W=NS*H;int st=((NB-1)*512+63*8+y0);vector<float>V(8*W);float w[8];for(int h=0;h<8;h++)w[h]=h*70;double last=0;
  for(int it=0;it<8;it++){auto after=[&](int h){return h==7?w[0]:w[h];};
   for(int h=0;h<8;h++)for(int k=0;k<NS;k++)for(int t=T;t<H;t++)V[h*W+k*H+t]=t*G*(1+COOK)+after(h);
   for(int t=T-1;t>=0;t--)for(int h=7;h>=0;h--){auto&X=h==7?Ls:L0;for(auto&l:X){float stop=t*G*(1+(t*G>1200?COOK:0))+after(h);int nh=min(7,h+1);float e=l.pb*(h==7||nh==7?w[0]:w[nh/2])+l.pb*TUBE*t*G;
     if(h==7||t*G<4500||t==0)for(auto&o:l.o){float best=-1e9;for(auto&q:o.second){float u=q.g/G;int k=u;const float*v=&V[(h==7?7:min(7,nh+q.even))*W+q.s*H+t+k];best=max(best,v[0]+(v[1]-v[0])*(u-k));}e+=o.first*best;}else e=-1;
     V[h*W+l.s*H+t]=(t==0&&(l.s&511)/8==63)?e:max(e,stop);}}
   double z=V[OPP*W+st*H];double d=0;for(int h=0;h<7;h++){float n=V[min(7,h+OPP)*W+st*H]-z;d=max(d,(double)fabs(n-w[h]));w[h]=n;}last=z;if(d<4)break;}
  S.ev=last;S.bust=0;S.V=V;S.B.assign(w,w+8);return S;}
 // 층 0: 보통. 층 1: 이번 턴에 고른 숫자가 모두 짝수 (결정체 배열을 낀 때만, 멈추면 +200)
 // 표는 T 너머도 "멈춘 값"으로 채워 두어 범위를 검사하지 않고 읽는다
 const int H=T+420,NS=512*NF,W=NS*H;const int Z=gear.crystal||gear.key,END=gear.crystal?(ODD?120:200):0; // 층 1 은 빨간 열쇠를 아직 쓰지 않은 상태로도 쓴다
 S.V.assign((Z+1)*W,0);S.B.assign((Z+1)*W,0);
 for(int z=0;z<=Z;z++)for(int s=0;s<NS;s++)for(int t=T;t<H;t++)S.V[z*W+s*H+t]=t*G+z*END;
 struct F{int at,even;float f;int at1;float f1;float now;};struct O{float p;int n;};vector<F>fs;vector<O>os;vector<array<int,2>>range;
 for(auto&l:Ls){array<int,2>q={(int)os.size(),(int)fs.size()};for(auto&o:l.o){os.push_back({o.first,(int)o.second.size()});for(auto&w:o.second){int k=w.g/G;float g1=w.g+(gear.key&&!w.even?100:0);int k1=g1/G;fs.push_back({w.s*H+k,w.even?W:0,w.g/G-k,w.s*H+k1,g1/G-k1,ELIXIR?(l.s/512/NB-w.s/512/NB)*100.f:0.f});}}range.push_back(q);l.o.clear();l.o.shrink_to_fit();}
 range.push_back({(int)os.size(),(int)fs.size()});
 const float*V=S.V.data(),*B=S.B.data();
 for(int t=T-1;t>=0;t--)for(size_t a=0;a<Ls.size();a++)for(int z=0;z<=Z;z++){auto&l=Ls[a];float e=TUBE*l.pb*t*G,b=l.pb,stop=t*G+(z&&t?END:0)+(t&&__builtin_popcount((l.s&511)/8)==3?AMBER:0)+(t&&t*G<900?SCOUT:0)+(t*G>1200?COOK*t*G:0);
  // 남은 주사위가 적고 누적이 크면 굴릴 이유가 없다: 굴려서 늘어날 점수를 넉넉히 3000 으로 잡아도 손해인 곳
  if((1-l.pb)*(t*G+3000)>stop){const F*q=&fs[range[a][1]];for(int k=range[a][0];k<range[a+1][0];k++){float best=-1;const F*w=q;for(int n=os[k].n;n--;q++){const float*v=V+(z?q->at1+q->even:q->at)+t;float c=v[0]+(v[1]-v[0])*(z?q->f1:q->f)+q->now;if(c>best)best=c,w=q;}
    e+=os[k].p*best;if(wantB){const float*v=B+(z?w->at1+w->even:w->at)+t;b+=os[k].p*(v[0]+(v[1]-v[0])*(z?w->f1:w->f));}}}
  int k=z*W+l.s*H+t;if(e>stop||(t==0&&(l.s&511)/8==63)){S.V[k]=e;S.B[k]=b;}else{S.V[k]=stop;S.B[k]=0;}}
 int st=Z*W+((NF-1)*512+63*8+y0)*H;LEFT=0;S.ev=S.V[st];S.bust=S.B[st];return S;}
string nm(vector<int>D){string s;for(int d:D)s+=string(N[d])+" ";return s;}
void init(){prepare();for(int i=0;i<24;i++)for(int k=1;k<7;k++)P[i][k]=1/6.;
 for(int k=1;k<7;k++){P[0][k]=k%2?.7/3:.1;P[12][k]=k%2?.1:.7/3;P[2][k]=(k==1||k==5)?.225:.1375;}}

// extra.js: 노랑 없는 덱에 흑금색이나 주황을 하나 더한 값. 노랑·주황·흑금색이 섞인 덱은 사이트에서 차이를 더해 어림한다.
int extra(){init();const char*K="mygeirnd";vector<vector<int>>Ds;vector<string>ks;
 for(int ob=0;ob<2;ob++)for(int g2=0;g2<2;g2++)for(int m=0;m<256;m++){if(m&2||(g2&&!(m>>2&1)))continue;
  vector<int>D;string s;for(int i=0;i<8;i++)if(m>>i&1)for(int q=0;q<(i==2&&g2?2:1);q++)D.push_back(i),s+=K[i];
  if(ob)D.push_back(9),D.push_back(9),s+="oo";
  if(D.size()>5)continue;while(D.size()<5)D.push_back(8);Ds.push_back(D);ks.push_back(s);}
 Gear g[7];g[1].one=50,g[1].five=25;g[2].one=25;g[3].five=25;g[4].straight=.1;g[5].kind=.1;g[6].crystal=true;
 vector<array<float,15>>o(Ds.size());vector<array<float,4>>w(Ds.size());
 for(int c=0;c<15;c++){bool orange=c>=13;int k=orange?(c-13)*7:c;resound=k>=7;G=50;T=10000/G;prepare();gear=k<7?g[k]:k==7?Gear():g[k-6];bool base=k==0||k==7;int at=k<7?0:8;
  #pragma omp parallel for schedule(dynamic)
  for(size_t i=0;i<Ds.size();i++){auto D=Ds[i];D.push_back(orange?10:11);auto s=solve(D,base);
   if(orange)w[i][(c-13)*2]=s.ev,w[i][(c-13)*2+1]=s.bust;else if(base)o[i][at]=s.ev,o[i][at+1]=s.bust;else o[i][k+(k<7?1:2)]=s.ev-o[i][at];}}
 puts("// tools/decks.cpp extra 가 만든 파일. 손으로 고치지 않는다.\n// GOLD: 열쇠의 덱(5개 이하)에 흑금색을 더한 값. 자리는 decks.js 와 같다.\nexport const GOLD = {");
 for(size_t i=0;i<Ds.size();i++){printf(" \"%s\":[",ks[i].c_str());for(int k=0;k<15;k++)printf(k==1||k==9?"%.3f%s":"%.1f%s",o[i][k],k<14?",":"");puts("],");}
 puts("};\n// ORANGE: 주황을 더했을 때 [기대 점수, 무효 확률, 울림의 휘장 기대 점수, 무효 확률]\nexport const ORANGE = {");
 for(size_t i=0;i<Ds.size();i++)printf(" \"%s\":[%.1f,%.3f,%.1f,%.3f],\n",ks[i].c_str(),w[i][0],w[i][1],w[i][2],w[i][3]);
 puts("};");return 0;}
// lime.js: 노랑·주황 없는 덱에 연두를 더한 값, 연두와 흑금색을 더한 값
int lime(){init();const char*K="mygeirnd";puts("// tools/decks.cpp lime x 가 만든 파일. 손으로 고치지 않는다.\n// LIME: 연두, LIME_GOLD: 연두와 흑금색을 더했을 때 [기대 점수, 무효 확률, 울림의 휘장 기대 점수, 무효 확률]");
 for(int gold=0;gold<2;gold++){vector<vector<int>>Ds;vector<string>ks;size_t most=5-gold;
 for(int ob=0;ob<2;ob++)for(int g2=0;g2<2;g2++)for(int m=0;m<256;m++){if(m&2||(g2&&!(m>>2&1)))continue;
  vector<int>D;string s;for(int i=0;i<8;i++)if(m>>i&1)for(int q=0;q<(i==2&&g2?2:1);q++)D.push_back(i),s+=K[i];
  if(ob)D.push_back(9),D.push_back(9),s+="oo";
  if(D.size()>most)continue;while(D.size()<most)D.push_back(8);D.push_back(12);if(gold)D.push_back(11);Ds.push_back(D);ks.push_back(s);}
 vector<array<float,4>>w(Ds.size());
 for(int e=0;e<2;e++){resound=e;G=50;T=10000/G;prepare();gear=Gear();
  #pragma omp parallel for schedule(dynamic)
  for(size_t i=0;i<Ds.size();i++){auto s=solve(Ds[i]);w[i][e*2]=s.ev;w[i][e*2+1]=s.bust;}}
 printf("export const %s = {\n",gold?"LIME_GOLD":"LIME");for(size_t i=0;i<Ds.size();i++)printf(" \"%s\":[%.1f,%.3f,%.1f,%.3f],\n",ks[i].c_str(),w[i][0],w[i][1],w[i][2],w[i][3]);puts("};");}
 return 0;}
int main(int argc,char**){if(argc>2)return lime();if(argc>1)return extra();init();const char*K="mygeirndwo"; // 민트 노랑 초록 흑단목 주철 로즈 밤하늘 인디고 하양 흑요석
 vector<vector<int>>Ds;vector<string>ks;
 for(int ob=0;ob<2;ob++)for(int g2=0;g2<2;g2++)for(int m=0;m<256;m++){if(g2&&!(m>>2&1))continue;
  vector<int>D;string s;for(int i=0;i<8;i++)if(m>>i&1)for(int q=0;q<(i==2&&g2?2:1);q++)D.push_back(i),s+=K[i];
  if(ob)D.push_back(9),D.push_back(9),s+="oo";
  if(D.size()>6)continue;while(D.size()<6)D.push_back(8);Ds.push_back(D);ks.push_back(s);}
 // 0: 장비 없음, 1~6: 장비 하나, 7: 울림의 휘장, 8~12: 울림의 휘장 + 소장품 하나
 Gear g[7];g[1].one=50,g[1].five=25;g[2].one=25;g[3].five=25;g[4].straight=.1;g[5].kind=.1;g[6].crystal=true;
 vector<array<float,15>>o(Ds.size());
 for(int c=0;c<13;c++){resound=c>=7;G=50;T=10000/G;prepare();gear=c<7?g[c]:c==7?Gear():g[c-6];bool base=c==0||c==7;int at=c<7?0:8;
  #pragma omp parallel for schedule(dynamic)
  for(size_t i=0;i<Ds.size();i++){auto s=solve(Ds[i],base);if(base)o[i][at]=s.ev,o[i][at+1]=s.bust;else o[i][c+(c<7?1:2)]=s.ev-o[i][at];}}
 puts("// tools/decks.cpp 가 만든 파일. 손으로 고치지 않는다.\n// 열쇠: 덱에 든 특수 주사위 글자(나머지는 하양).\n// 값: 장비 없을 때 [기대 점수, 꽝 확률], 이어서 장비 하나를 더했을 때 늘어나는 점수\n// [반석의 휘장 Lv.1, 메카 모형, 모조 장검, 자전거 모형, 낡은 알람시계, 결정체 배열],\n// 이어서 울림의 휘장을 꼈을 때 [기대 점수, 꽝 확률, 메카, 장검, 자전거, 알람시계, 결정체]\nexport const DECKS = {");
 for(size_t i=0;i<Ds.size();i++){printf(" \"%s\":[",ks[i].c_str());for(int k=0;k<15;k++)printf(k==1||k==9?"%.3f%s":"%.1f%s",o[i][k],k<14?",":"");puts("],");}puts("};");}
