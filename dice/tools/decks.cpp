// 모든 덱의 턴당 기대 점수와 꽝 확률을 계산해 site/js/decks.js 를 만든다 (CPU 2개에서 4분쯤).
//   g++ -O3 -march=native -fopenmp tools/decks.cpp -o /tmp/decks && /tmp/decks > site/js/decks.js
// 방법: 누적 점수(50점 간격, 사이는 선형 보간)와 남은 주사위, 노랑의 상태마다 가능한 모든 굴림을 세어
// "멈추기"와 "더 굴리기" 중 기대 점수가 큰 쪽을 고르는 동적 계획법.
// 가정: 득점이 없으면 그 턴 0점. 하양은 효과 없이 각 숫자 1/6.
#include <bits/stdc++.h>
using namespace std;
// 주사위 번호. 새 주사위를 더할 때는 여기, init() 의 확률, gains() 의 효과, main() 의 K 를 함께 고친다
const char*N[]={"민트","노랑","초록","흑단목","주철II","로즈II","밤하늘","인디고","하양"};
double P[9][7];
bool triIron,hot,yhot;
const int G=50,T=200;
struct Opt{short s;float g;};
struct Ctx{int d[6];int yi,eb,in,ir,ro,ni;};
int combo(const int*v,int m){int c[7]={0},n=0;for(int i=0;i<6;i++)if(m>>i&1)c[v[i]]++,n++;
 if(n==1)return c[1]?100:c[5]?50:0;
 for(int k=1;k<7;k++)if(c[k]==n&&n>=3){int b=k==1?1000:k*100;return b<<(n-3);}
 if(n==5){bool a=1,b=1;for(int k=1;k<=5;k++){a&=c[k]==1;b&=c[k+1]==1;}return a?500:b?750:0;}
 if(n==6){bool a=1;for(int k=1;k<7;k++)a&=c[k]==1;if(a)return 1500;int p=0;for(int k=1;k<7;k++)p+=c[k]==2;if(p==3)return 1000;}
 return 0;}
void gains(const Ctx&x,const int*v,int R,float*out){ // out[mask] or -1
 int base[64];float bon[64];
 for(int m=R;m;m=(m-1)&R){base[m]=combo(v,m);bon[m]=0;if(!base[m])continue;int n=__builtin_popcount(m);
  bool has=0,same=1;int f=v[__builtin_ctz(m)];for(int i=0;i<6;i++)if(m>>i&1){has|=v[i]==1||v[i]==5;same&=v[i]==f;}
  bool kind=n>=3&&same,tp=n==6&&base[m]==1000&&!same,single=n==1,str=!kind&&!tp&&!single;
  if(x.ir>=0&&m>>x.ir&1&&(tp||(kind&&(n>=4||triIron))))bon[m]+=50;
  if(x.ro>=0&&m>>x.ro&1&&(single||str))bon[m]+=50;
  if(x.ni>=0&&m>>x.ni&1&&!has)bon[m]+=100;}
 float b[2][64];b[0][0]=b[1][0]=0;
 for(int m=1;m<64;m++){out[m]=-1;if(m&~R)continue;int low=m&-m;for(int q=0;q<2;q++){float z=-1;for(int s=m;s;s=(s-1)&m)if(s&low&&base[s]&&b[q][m^s]>=0)z=max(z,base[s]*(q?1.1f:1.f)+bon[s]+b[q][m^s]);b[q][m]=z;}
  int n=__builtin_popcount(m);bool q=(x.eb>=0&&m>>x.eb&1&&n%2==0)||(x.in>=0&&m>>x.in&1&&n%2==1);out[m]=b[q][m];}
}
struct Sol{Ctx x;vector<float>V,B;double ev,bust;};
Sol solve(vector<int>D,bool wantB=true){Sol S;Ctx&x=S.x;x.yi=x.eb=x.in=x.ir=x.ro=x.ni=-1;for(int i=0;i<6;i++){x.d[i]=D[i];if(D[i]==1)x.yi=i;if(D[i]==3)x.eb=i;if(D[i]==4)x.ir=i;if(D[i]==5)x.ro=i;if(D[i]==6)x.ni=i;if(D[i]==7)x.in=i;}
 struct L{int s;vector<pair<float,vector<Opt>>>o;float pb;};vector<L>Ls;
 for(int R=1;R<64;R++)for(int y=(x.yi<0?7:0);y<8;y++){
  bool yin=x.yi>=0&&R>>x.yi&1;if(y==0&&R!=63)continue;
  L l;l.s=R*8+y;l.pb=0;map<vector<pair<short,float>>,double>mp;
  int v[6]={0};function<void(int,double)>rec=[&](int i,double p){if(i==6){float g[64];gains(x,v,R,g);int ny=y;if(yin)ny=(y==0)?v[x.yi]:7;
    vector<pair<short,float>>o;for(int m=1;m<64;m++)if(g[m]>=0){int r=R^m;int yy=ny;short s;if(r)s=r*8+yy;else {if(!hot)s=-1;else{ if(!yhot&&x.yi>=0&&ny<7&&ny>0)yy=0; s=63*8+yy;}}o.push_back({s,g[m]});}
    if(o.empty())l.pb+=p;else mp[o]+=p;return;}
   if(!(R>>i&1)){v[i]=0;rec(i+1,p);return;}
   if(i==x.yi&&y>=1&&y<=6){v[i]=y;rec(i+1,p);return;}
   for(int k=1;k<7;k++){v[i]=k;rec(i+1,p*P[x.d[i]][k]);}};
  rec(0,1);for(auto&e:mp){vector<Opt>o;for(auto&q:e.first)o.push_back({q.first,q.second});l.o.push_back({(float)e.second,o});}Ls.push_back(move(l));}
 S.V.assign(512*(T+1),0);S.B.assign(512*(T+1),0);
 auto look=[&](vector<float>&A,int s,float t,bool isV){float u=t/G;int i=u;if(i>=T)return isV?t:0.f;float f=u-i;float*a=&A[s*(T+1)];return a[i]*(1-f)+a[i+1]*f;};
 for(int t=T;t>=0;t--)for(auto&l:Ls){double e=0,b=l.pb;if(t<T)for(auto&o:l.o){float best=-1;const Opt*w=0;for(auto&q:o.second){float tt=t*G+q.g;float z=q.s<0?tt:look(S.V,q.s,tt,1);if(z>best)best=z,w=&q;}e+=o.first*best;b+=o.first*(w->s<0?0:look(S.B,w->s,t*G+w->g,0));}
  int k=l.s*(T+1)+t;if(e>t*G||(t==0&&l.s/8==63)){S.V[k]=e;S.B[k]=b;}else{S.V[k]=t*G;S.B[k]=0;}}
 int st=63*8+(x.yi<0?7:0);S.ev=S.V[st*(T+1)];S.bust=S.B[st*(T+1)];return S;}
string nm(vector<int>D){string s;for(int d:D)s+=string(N[d])+" ";return s;}
void init(){for(int i=0;i<9;i++)for(int k=1;k<7;k++)P[i][k]=1/6.;
 for(int k=1;k<7;k++){P[0][k]=k%2?.7/3:.1;P[2][k]=(k==1||k==5)?.225:.1375;}}

int main(){init();const char*K="mygeirnd"; // 민트 노랑 초록 흑단목 주철 로즈 밤하늘 인디고
 vector<vector<int>>Ds;vector<string>ks;for(int m=0;m<256;m++){int n=__builtin_popcount(m);if(n>6)continue;vector<int>D;string s;for(int i=0;i<8;i++)if(m>>i&1)D.push_back(i),s+=K[i];while(D.size()<6)D.push_back(8);Ds.push_back(D);ks.push_back(s);}
 vector<array<float,8>>o(Ds.size());
 for(int h=0;h<2;h++)for(int t=0;t<2;t++){hot=h==0;yhot=1;triIron=t;
 #pragma omp parallel for schedule(dynamic)
 for(size_t i=0;i<Ds.size();i++){if(t&&ks[i].find('i')==string::npos){o[i][h*4+2]=o[i][h*4];o[i][h*4+3]=o[i][h*4+1];continue;}auto s=solve(Ds[i]);o[i][h*4+t*2]=s.ev;o[i][h*4+t*2+1]=s.bust;}}
 puts("// tools/decks.cpp 가 만든 파일. 손으로 고치지 않는다.\n// 열쇠: 덱에 든 특수 주사위 글자(나머지는 하양). 값: [기대 점수, 꽝 확률] 4쌍 =\n// 전부 득점 시 다시 굴림 O·주철 트리플 X, O·O, X·X, X·O\nexport const DECKS = {");
 for(size_t i=0;i<Ds.size();i++){printf(" \"%s\":[",ks[i].c_str());for(int k=0;k<8;k++)printf(k%2?"%.3f%s":"%.1f%s",o[i][k],k<7?",":"");puts("],");}puts("};");}
