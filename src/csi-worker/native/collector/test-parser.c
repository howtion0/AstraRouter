#define main collector_main
#include "csi-collect.c"
#undef main
#include <assert.h>
int main(void) {
 unsigned char b[1024]={0}; struct attr a[8];size_t n=0;uint32_t x=123;
 assert(put(b,&n,3,&x,sizeof(x))==0);
 assert(attrs(b,n,a,8)==0&&u32(&a[3])==123);
 assert(attrs(b,n-1,a,8)==-1); /* truncated payload/padding */
 assert(attrs(b,3,a,8)==-1); /* incomplete header */
 assert(put(b,&n,3,&x,sizeof(x))==0);
 assert(attrs(b,n,a,8)==-1); /* duplicate attribute */
 ((struct nlattr*)b)->nla_len=0;assert(attrs(b,n,a,8)==-1);
 ((struct nlattr*)b)->nla_len=65535;assert(attrs(b,n,a,8)==-1);
 n=1020;assert(put(b,&n,3,&x,sizeof(x))==-1);
 puts("PASS: collector attribute truncation/duplicate/length/capacity rejection; synthetic parser test only");
 return 0;
}
