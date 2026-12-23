#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "rknn_api.h"

int main(int argc,char **argv){
    if(argc!=10){fprintf(stderr,"usage: triage MODEL 8_FEATURES\n");return 2;}
    float features[8];
    for(int i=0;i<8;i++){
        char *end=NULL;features[i]=strtof(argv[i+2],&end);
        if(!end||*end||!isfinite(features[i])||features[i]<0||features[i]>1)return 2;
    }
    rknn_context ctx=0;
    int ret=rknn_init(&ctx,argv[1],0,0,NULL);
    if(ret!=RKNN_SUCC){fprintf(stderr,"rknn_init=%d\n",ret);return 3;}
    rknn_tensor_attr attr;
    memset(&attr,0,sizeof(attr));
    ret=rknn_query(ctx,RKNN_QUERY_INPUT_ATTR,&attr,sizeof(attr));
    if(ret!=RKNN_SUCC||attr.n_dims!=4||attr.fmt!=RKNN_TENSOR_NHWC||
       attr.dims[0]!=1||attr.dims[1]!=1||attr.dims[2]!=1||attr.dims[3]!=8){
        fprintf(stderr,"unexpected RKNN input shape or format\n");rknn_destroy(ctx);return 4;
    }
    rknn_input input;
    memset(&input,0,sizeof(input));
    input.index=0;input.buf=features;input.size=sizeof(features);input.type=RKNN_TENSOR_FLOAT32;input.fmt=RKNN_TENSOR_NHWC;
    ret=rknn_inputs_set(ctx,1,&input);
    if(ret!=RKNN_SUCC||(ret=rknn_run(ctx,NULL))!=RKNN_SUCC){
        fprintf(stderr,"rknn_run=%d\n",ret);rknn_destroy(ctx);return 4;
    }
    rknn_output output;
    memset(&output,0,sizeof(output));output.want_float=1;
    ret=rknn_outputs_get(ctx,1,&output,NULL);
    if(ret!=RKNN_SUCC||output.size<3*sizeof(float)){fprintf(stderr,"rknn_output=%d\n",ret);rknn_destroy(ctx);return 5;}
    float *v=(float *)output.buf;
    int winner=0;for(int i=1;i<3;i++)if(v[i]>v[winner])winner=i;
    double denom=0;for(int i=0;i<3;i++)denom+=exp((double)v[i]-v[winner]);
    double confidence=1.0/denom;
    rknn_perf_run perf; memset(&perf,0,sizeof(perf));
    rknn_query(ctx,RKNN_QUERY_PERF_RUN,&perf,sizeof(perf));
    if(!isfinite(confidence)){rknn_outputs_release(ctx,1,&output);rknn_destroy(ctx);return 6;}
    printf("{\"classId\":%d,\"confidence\":%.6f,\"runMicros\":%lld}\n",winner,confidence,(long long)perf.run_duration);
    rknn_outputs_release(ctx,1,&output);rknn_destroy(ctx);
    return 0;
}
