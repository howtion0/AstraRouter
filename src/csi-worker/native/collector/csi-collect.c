// SPDX-License-Identifier: GPL-2.0-only
/* Bounded raw IAX-compatible CSI event collector. No radio/configuration writes. */
#define _GNU_SOURCE
#include <linux/netlink.h>
#include <linux/genetlink.h>
#include <linux/nl80211.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <net/if.h>
#include <poll.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#define OUI 0x001735
#define SUBCMD 0x24
#define HDR 0x4d
#define DATA 0x4e
#define MAX_MESSAGE 131072
struct attr { const unsigned char *p; size_t n; };
/* Reject malformed/truncated attributes and duplicates, including trailing garbage. */
static int attrs(const unsigned char *p, size_t len, struct attr *out, size_t cap) {
 memset(out,0,sizeof(*out)*cap);
 while(len) {
  struct nlattr a; size_t step; unsigned int type;
  if(len<sizeof(a))return -1;
  memcpy(&a,p,sizeof(a));
  if(a.nla_len<sizeof(a)||a.nla_len>len)return -1;
  step=NLA_ALIGN(a.nla_len); if(step>len)return -1;
  type=a.nla_type&NLA_TYPE_MASK;
  if(type<cap){if(out[type].p)return -1;out[type].p=p+sizeof(a);out[type].n=a.nla_len-sizeof(a);}
  p+=step;len-=step;
 }
 return 0;
}
static uint32_t u32(const struct attr *a) {uint32_t v=0;if(a->n==4)memcpy(&v,a->p,4);return v;}
static int put(unsigned char *buf,size_t *n,unsigned int type,const void *p,size_t len) {
 size_t step=NLA_ALIGN(NLA_HDRLEN+len); struct nlattr a;
 if(*n+step>1024||len>UINT16_MAX-NLA_HDRLEN)return -1;
 a.nla_type=type;a.nla_len=NLA_HDRLEN+len;memcpy(buf+*n,&a,sizeof(a));
 memcpy(buf+*n+NLA_HDRLEN,p,len);memset(buf+*n+a.nla_len,0,step-a.nla_len);*n+=step;return 0;
}
static int request(int fd,uint16_t family,uint8_t cmd,uint32_t seq,const unsigned char *a,size_t alen) {
 unsigned char b[1200]={0};struct nlmsghdr *n=(void*)b;struct genlmsghdr *g=(void*)(b+NLMSG_HDRLEN);
 struct sockaddr_nl dst={.nl_family=AF_NETLINK};
 n->nlmsg_len=NLMSG_HDRLEN+GENL_HDRLEN+alen;n->nlmsg_type=family;n->nlmsg_flags=NLM_F_REQUEST|NLM_F_ACK;n->nlmsg_seq=seq;
 g->cmd=cmd;g->version=1;memcpy(b+NLMSG_HDRLEN+GENL_HDRLEN,a,alen);
 return sendto(fd,b,n->nlmsg_len,0,(void*)&dst,sizeof(dst))==(ssize_t)n->nlmsg_len?0:-1;
}
static long long millis(void){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec*1000LL+t.tv_nsec/1000000;}
static ssize_t receive(int fd,unsigned char *b,long long deadline) {
 struct sockaddr_nl peer={0};struct iovec v={b,MAX_MESSAGE};struct msghdr m={.msg_name=&peer,.msg_namelen=sizeof(peer),.msg_iov=&v,.msg_iovlen=1};
 struct pollfd p={fd,POLLIN,0};long long remain=deadline-millis();int r;
 if(remain<=0)return 0;
 do {r=poll(&p,1,(int)remain);}while(r<0&&errno==EINTR);
 if(r<=0)return r;
 ssize_t n=recvmsg(fd,&m,0);
 if(n<0)return -1;
 if((m.msg_flags&MSG_TRUNC)||peer.nl_pid!=0){errno=EPROTO;return -1;}
 return n;
}
static int writeall(int fd,const void *ptr,size_t len){const unsigned char*p=ptr;while(len){ssize_t n=write(fd,p,len);if(n<0&&errno==EINTR)continue;if(n<=0)return -1;p+=n;len-=n;}return 0;}
static void le32(unsigned char*p,uint32_t n){for(int i=0;i<4;i++)p[i]=(unsigned char)(n>>(8*i));}
static int save(int dirfd,unsigned int index,struct attr *v) {
 char name[40];unsigned char header[16]="ASTRCSI1";int fd,rc;
 if(!v[HDR].n||v[HDR].n>4096||!v[DATA].n||v[DATA].n>60000)return -1;
 snprintf(name,sizeof(name),"sample-%03u.csiraw",index);
 fd=openat(dirfd,name,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC,0600);if(fd<0)return -1;
 le32(header+8,v[HDR].n);le32(header+12,v[DATA].n);
 rc=writeall(fd,header,sizeof(header))||writeall(fd,v[HDR].p,v[HDR].n)||writeall(fd,v[DATA].p,v[DATA].n)||fsync(fd);
 if(close(fd))rc=-1;
 if(rc){unlinkat(dirfd,name,0);return -1;}
 printf("{\"sample\":%u,\"headerBytes\":%zu,\"dataBytes\":%zu,\"format\":\"opaque-csiraw-v1\"}\n",index,v[HDR].n,v[DATA].n);fflush(stdout);return 0;
}
int main(int argc,char**argv) {
 int fd=-1,dir=-1,family=0,rc=1,subscribed=0;unsigned int iface,seconds,max,count=0;uint32_t oui=OUI,sub=SUBCMD;size_t alen=0;unsigned char a[1024],*b=NULL;struct sockaddr_nl local={.nl_family=AF_NETLINK};long long deadline;struct stat st;
 if(argc!=5){fprintf(stderr,"usage: csi-collect INTERFACE PRIVATE_OUTPUT_DIR SECONDS(1..30) MAX_SAMPLES(1..64)\n");return 2;}
 char *end;unsigned long n=strtoul(argv[3],&end,10);if(*end||n<1||n>30)return 2;seconds=n;n=strtoul(argv[4],&end,10);if(*end||n<1||n>64)return 2;max=n;
 iface=if_nametoindex(argv[1]);if(!iface){perror("interface");goto out;}
 dir=open(argv[2],O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);if(dir<0||fstat(dir,&st)||st.st_uid!=geteuid()||(st.st_mode&0077)){fprintf(stderr,"output directory must be owned by caller and mode0700\n");goto out;}
 b=malloc(MAX_MESSAGE);if(!b)goto out;
 fd=socket(AF_NETLINK,SOCK_RAW|SOCK_CLOEXEC,NETLINK_GENERIC);if(fd<0||bind(fd,(void*)&local,sizeof(local))){perror("netlink");goto out;}
 put(a,&alen,CTRL_ATTR_FAMILY_NAME,"nl80211",8);if(request(fd,GENL_ID_CTRL,CTRL_CMD_GETFAMILY,1,a,alen))goto out;
 deadline=millis()+3000;
 while(!family) {
  ssize_t len=receive(fd,b,deadline);if(len<=0){fprintf(stderr,"nl80211 resolution timed out/failed\n");goto out;}
  struct nlmsghdr*h;for(h=(void*)b;NLMSG_OK(h,len);h=NLMSG_NEXT(h,len)){
   if(h->nlmsg_seq!=1)continue;
   if(h->nlmsg_type==NLMSG_ERROR){struct nlmsgerr *e=NLMSG_DATA(h);if(h->nlmsg_len<NLMSG_LENGTH(sizeof(*e))||e->error){fprintf(stderr,"family request rejected\n");goto out;}continue;}
   if(h->nlmsg_type==GENL_ID_CTRL&&h->nlmsg_len>=NLMSG_HDRLEN+GENL_HDRLEN){struct attr v[CTRL_ATTR_MAX+1];if(attrs((void*)h+NLMSG_HDRLEN+GENL_HDRLEN,h->nlmsg_len-NLMSG_HDRLEN-GENL_HDRLEN,v,CTRL_ATTR_MAX+1)||v[CTRL_ATTR_FAMILY_ID].n!=2)goto out;uint16_t f;memcpy(&f,v[CTRL_ATTR_FAMILY_ID].p,2);family=f;}
  }
  if(len)goto out;
 }
 alen=0;put(a,&alen,NL80211_ATTR_IFINDEX,&iface,4);put(a,&alen,NL80211_ATTR_VENDOR_ID,&oui,4);put(a,&alen,NL80211_ATTR_VENDOR_SUBCMD,&sub,4);
 if(request(fd,family,NL80211_CMD_VENDOR,2,a,alen))goto out;
 deadline=millis()+seconds*1000LL;
 while(count<max){
  ssize_t len=receive(fd,b,deadline);if(!len)break;if(len<0){perror("receive");goto out;}
  struct nlmsghdr*h;for(h=(void*)b;NLMSG_OK(h,len);h=NLMSG_NEXT(h,len)){
   if(h->nlmsg_type==NLMSG_OVERRUN){fprintf(stderr,"netlink overrun; capture incomplete\n");goto out;}
   if(h->nlmsg_type==NLMSG_ERROR){struct nlmsgerr *e=NLMSG_DATA(h);if(h->nlmsg_len<NLMSG_LENGTH(sizeof(*e)))goto out;if(e->error){fprintf(stderr,"vendor request error=%d\n",e->error);goto out;}if(h->nlmsg_seq==2&&!subscribed){subscribed=1;puts("{\"subscribed\":true}");fflush(stdout);}continue;}
   if(!subscribed)continue;
   if(h->nlmsg_type!=family||h->nlmsg_len<NLMSG_HDRLEN+GENL_HDRLEN)continue;
   struct genlmsghdr*g=NLMSG_DATA(h);if(g->cmd!=NL80211_CMD_VENDOR)continue;
   struct attr v[NL80211_ATTR_MAX+1],c[DATA+1];
   if(attrs((void*)g+GENL_HDRLEN,h->nlmsg_len-NLMSG_HDRLEN-GENL_HDRLEN,v,NL80211_ATTR_MAX+1)||u32(&v[NL80211_ATTR_VENDOR_ID])!=OUI||u32(&v[NL80211_ATTR_VENDOR_SUBCMD])!=SUBCMD||!v[NL80211_ATTR_VENDOR_DATA].p)continue;
   if(attrs(v[NL80211_ATTR_VENDOR_DATA].p,v[NL80211_ATTR_VENDOR_DATA].n,c,DATA+1)||save(dir,count+1,c))goto out;
   count++;if(count>=max)break;
  }
  if(count<max&&len){fprintf(stderr,"trailing malformed netlink message\n");goto out;}
 }
 fprintf(stderr,"capture ended samples=%u; zero samples is NOT CSI success; opaque data needs decoder validation\n",count);rc=count?0:3;
 out:if(fd>=0)close(fd);if(dir>=0)close(dir);free(b);return rc;
}
